import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../src/controllers/controllers.js';
import { gameFactory } from '../src/game-factory.js';
import { GameSetup } from '../src/game-setup.js';
import { ModifierEffect } from '../src/repository/effect-types.js';
import { StateBuilder } from './helpers/state-builder.js';
import { mockRepository, MockCardRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    creatures: {
        'basic-creature': mockRepository.getCreature('basic-creature'),
        'mixed-cost-creature': {
            templateId: 'mixed-cost-creature',
            name: 'Mixed Cost Creature',
            maxHp: 100,
            type: 'fire',
            weakness: 'water',
            retreatCost: 1,
            attacks: [{ name: 'Mixed Attack', damage: 30, energyRequirements: [{ type: 'fire', amount: 1 }, { type: 'colorless', amount: 1 }] }],
        },
        'double-cost-creature': {
            templateId: 'double-cost-creature',
            name: 'Double Cost Creature',
            maxHp: 100,
            type: 'fire',
            weakness: 'water',
            retreatCost: 1,
            attacks: [{ name: 'Double Attack', damage: 30, energyRequirements: [{ type: 'fire', amount: 2 }] }],
        },
    },
    supporters: {
        'draw-supporter': {
            templateId: 'draw-supporter',
            name: 'Draw Supporter',
            effects: [{ type: 'draw', amount: { type: 'constant', value: 1 }}],
        },
    },
    items: {
        'draw-item': {
            templateId: 'draw-item',
            name: 'Draw Item',
            effects: [{ type: 'draw', amount: { type: 'constant', value: 1 }}],
        },
    },
});

function withPassive(modifier: ModifierEffect) {
    return (state: ControllerState<Controllers>) => {
        state.effects.activePassiveEffects.push({
            id: `${state.effects.nextEffectId++}`,
            sourcePlayer: 1,
            effectName: 'Test Effect',
            effect: modifier,
            duration: modifier.duration,
            createdTurn: state.turnCounter.turnNumber,
        });
    };
}

/** Lets the default bot respond once to the given state and returns the resulting state */
function playBotAction(...customizers: Array<(state: ControllerState<Controllers>) => void>): ControllerState<Controllers> {
    const factory = gameFactory(repository);
    const initialState = StateBuilder.createActionPhaseState(StateBuilder.combine(
        StateBuilder.withCreatures(0, 'mixed-cost-creature'),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withNoEnergy(0),
        StateBuilder.withDeck(0, [{ templateId: 'basic-creature' }, { templateId: 'basic-creature' }]),
        ...customizers,
    ))!;
    const players = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Driver state parameter is untyped for tests
    const driver = factory.getGameDriver(players, new GameSetup().getDefaultParams(), [ 'Bot', 'Opponent' ], initialState as any);

    driver.resume();
    driver.handleSyncResponses();
    driver.resume();
    return driver.getState() as ControllerState<Controllers>;
}

describe('Default bot only makes moves the game accepts', () => {
    const basicInHand = StateBuilder.withHand(0, [{ templateId: 'basic-creature' }]);
    const oneFire = StateBuilder.withEnergy('mixed-cost-creature-0', { fire: 1 });
    const twoFire = StateBuilder.withEnergy('mixed-cost-creature-0', { fire: 2 });

    it('does not count one energy toward both a typed and a colorless requirement', () => {
        const state = playBotAction(oneFire, basicInHand);

        expect(state.field.creatures[0]).to.have.length(2, 'the bot should bench instead of attacking');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('does something else when its attack is prevented', () => {
        const state = playBotAction(twoFire, basicInHand, withPassive({
            type: 'prevent-attack',
            target: { player: 'opponent', position: 'active' },
            duration: { type: 'until-end-of-next-turn' },
        }));

        expect(state.field.creatures[0]).to.have.length(2);
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('does something else when a cost increase makes its attack unaffordable', () => {
        const state = playBotAction(twoFire, basicInHand, withPassive({
            type: 'attack-energy-cost-modifier',
            amount: { type: 'constant', value: 1 },
            target: { player: 'opponent' },
            duration: { type: 'until-end-of-next-turn' },
        }));

        expect(state.field.creatures[0]).to.have.length(2);
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('attacks when a cost reduction makes its attack affordable', () => {
        const state = playBotAction(
            StateBuilder.withCreatures(0, 'double-cost-creature'),
            StateBuilder.withEnergy('double-cost-creature-0', { fire: 1 }),
            withPassive({
                type: 'attack-energy-cost-modifier',
                amount: { type: 'constant', value: -1 },
                target: { player: 'opponent' },
                duration: { type: 'until-end-of-next-turn' },
            }),
        );

        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('skips a prevented card type and plays another card', () => {
        const state = playBotAction(
            StateBuilder.withHand(0, [{ templateId: 'draw-supporter', type: 'supporter' }, { templateId: 'draw-item', type: 'item' }]),
            withPassive({
                type: 'prevent-playing',
                cardTypes: [ 'supporter' ],
                target: 'opponent',
                duration: { type: 'until-end-of-next-turn' },
            }),
        );

        expect(state.hand[0].map(card => card.templateId)).to.have.members([ 'draw-supporter', 'basic-creature' ], 'the item should have been played for a card');
        expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ 'draw-item' ]);
    });
});
