import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { HandlerDataBuilder } from '../helpers/handler-data-builder.js';
import { HandlerData } from '../../src/game-handler.js';
import { DefaultBotHandler } from '../../src/handlers/default-bot-handler.js';
import { ResponseMessage } from '../../src/messages/response-message.js';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { StatusEffectType } from '../../src/controllers/status-effect-controller.js';
import { mockRepository, MockCardRepository } from '../mock-repository.js';
import { Controllers } from '../../src/controllers/controllers.js';
import { gameFactory } from '../../src/game-factory.js';
import { GameSetup } from '../../src/game-setup.js';
import { ModifierEffect } from '../../src/repository/effect-types.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { CreatureData } from '../../src/repository/card-types.js';

function withAttachedEnergy(instanceId: string, fire: number) {
    return (data: HandlerData) => {
        data.energy.attachedEnergyByInstance[instanceId] = {
            grass: 0, fire, water: 0, lightning: 0, psychic: 0, fighting: 0, darkness: 0, metal: 0, colorless: 0,
        };
    };
}

function collectPushed(): { queue: { push: (m: ResponseMessage) => void }; pushed: ResponseMessage[] } {
    const pushed: ResponseMessage[] = [];
    return { queue: { push: (m: ResponseMessage) => pushed.push(m) }, pushed };
}

/*
 * Regression coverage for a real bug found via lambda-simulator: the "default"
 * bot strategy decided whether to attack purely from energy requirements,
 * never checking sleep/paralysis - so it kept attacking every turn regardless,
 * contributing to genuine infinite-stall game timeouts.
 */
describe('DefaultBotHandler respects sleep/paralysis', () => {
    it('does not attack while asleep and falls through to ending the turn', () => {
        const handlerData = HandlerDataBuilder.default(
            HandlerDataBuilder.withCurrentPlayer(0),
            HandlerDataBuilder.withCreatures(0, 'basic-creature'),
            HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            withAttachedEnergy('basic-creature-0', 1),
            HandlerDataBuilder.withStatusEffects(0, [{ type: StatusEffectType.ASLEEP, appliedTurn: 1 }]),
        );

        const handler = new DefaultBotHandler(mockRepository);
        const { queue, pushed } = collectPushed();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for HandlerResponsesQueue
        handler.handleAction(handlerData, queue as any);

        expect(pushed).to.have.length(1);
        expect(pushed[0]).to.not.be.instanceOf(AttackResponseMessage);
        expect(pushed[0]).to.be.instanceOf(EndTurnResponseMessage);
    });

    it('does not attack while paralyzed and falls through to ending the turn', () => {
        const handlerData = HandlerDataBuilder.default(
            HandlerDataBuilder.withCurrentPlayer(0),
            HandlerDataBuilder.withCreatures(0, 'basic-creature'),
            HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            withAttachedEnergy('basic-creature-0', 1),
            HandlerDataBuilder.withStatusEffects(0, [{ type: StatusEffectType.PARALYZED, appliedTurn: 1 }]),
        );

        const handler = new DefaultBotHandler(mockRepository);
        const { queue, pushed } = collectPushed();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for HandlerResponsesQueue
        handler.handleAction(handlerData, queue as any);

        expect(pushed).to.have.length(1);
        expect(pushed[0]).to.not.be.instanceOf(AttackResponseMessage);
        expect(pushed[0]).to.be.instanceOf(EndTurnResponseMessage);
    });

    it('still attacks with the same energy once no status effect is active (sanity baseline)', () => {
        const handlerData = HandlerDataBuilder.default(
            HandlerDataBuilder.withCurrentPlayer(0),
            HandlerDataBuilder.withCreatures(0, 'basic-creature'),
            HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            withAttachedEnergy('basic-creature-0', 1),
        );

        const handler = new DefaultBotHandler(mockRepository);
        const { queue, pushed } = collectPushed();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for HandlerResponsesQueue
        handler.handleAction(handlerData, queue as any);

        expect(pushed).to.have.length(1);
        expect(pushed[0]).to.be.instanceOf(AttackResponseMessage);
    });
});

function creature(templateId: string, retreatCost: number, attacks: CreatureData['attacks']): CreatureData {
    return { templateId, name: templateId, maxHp: 100, type: 'fire', weakness: 'water', retreatCost, attacks };
}

const hit = { name: 'Hit', damage: 30, energyRequirements: [{ type: 'fire' as const, amount: 1 }] };

const repository = new MockCardRepository({
    creatures: {
        'basic-creature': mockRepository.getCreature('basic-creature'),
        hitter: creature('hitter', 1, [ hit ]),
        'weak-hitter': creature('weak-hitter', 0, [{ name: 'Tap', damage: 10, energyRequirements: [] }]),
        'water-hitter': creature('water-hitter', 1, [{ name: 'Splash', damage: 30, energyRequirements: [{ type: 'water', amount: 1 }] }]),
        'two-attacks': creature('two-attacks', 1, [ hit, { name: 'Big Hit', damage: 50, energyRequirements: [{ type: 'fire', amount: 2 }] }]),
        singer: creature('singer', 0, [{ name: 'Sing', damage: 0, energyRequirements: [{ type: 'colorless', amount: 1 }] }]),
        'heavy-singer': creature('heavy-singer', 1, [{ name: 'Sing', damage: 0, energyRequirements: [{ type: 'colorless', amount: 1 }] }]),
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

function withPassive(modifier: ModifierEffect, sourcePlayer = 0) {
    return (state: ControllerState<Controllers>) => {
        state.effects.activePassiveEffects.push({
            id: `${state.effects.nextEffectId++}`,
            sourcePlayer,
            effectName: 'Test Effect',
            effect: modifier,
            duration: modifier.duration,
            createdTurn: state.turnCounter.turnNumber,
        });
    };
}

/** Lets the default bots respond until the given condition holds, or for a bounded number of moves */
function playBots(done: (state: ControllerState<Controllers>) => boolean, ...customizers: Array<(state: ControllerState<Controllers>) => void>): ControllerState<Controllers> {
    const factory = gameFactory(repository);
    const initialState = StateBuilder.createActionPhaseState(StateBuilder.combine(
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withNoEnergy(0),
        StateBuilder.withDeck(0, [{ templateId: 'basic-creature' }, { templateId: 'basic-creature' }]),
        StateBuilder.withDeck(1, [{ templateId: 'basic-creature' }, { templateId: 'basic-creature' }]),
        ...customizers,
    ))!;
    const players = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Driver state parameter is untyped for tests
    const driver = factory.getGameDriver(players, new GameSetup().getDefaultParams(), [ 'Bot', 'Opponent' ], initialState as any);

    driver.resume();
    for (let move = 0; move < 20 && !done(driver.getState() as ControllerState<Controllers>); move++) {
        driver.handleSyncResponses();
        driver.resume();
    }
    return driver.getState() as ControllerState<Controllers>;
}

const turnPassed = (state: ControllerState<Controllers>) => state.turn !== 0;
const energyOn = (state: ControllerState<Controllers>, instanceId: string) => Object.values(state.energy.attachedEnergyByInstance[instanceId] ?? {}).reduce((sum, count) => sum + count, 0);

describe('Default bot only makes moves the game accepts', () => {
    /** Lets the default bot respond once, from a mixed cost creature facing a basic one */
    const playOneMove = (...customizers: Array<(state: ControllerState<Controllers>) => void>) => {
        let moves = 0;
        return playBots(() => moves++ > 0, StateBuilder.withCreatures(0, 'mixed-cost-creature'), ...customizers);
    };

    const basicInHand = StateBuilder.withHand(0, [{ templateId: 'basic-creature' }]);
    const oneFire = StateBuilder.withEnergy('mixed-cost-creature-0', { fire: 1 });
    const twoFire = StateBuilder.withEnergy('mixed-cost-creature-0', { fire: 2 });

    it('does not count one energy toward both a typed and a colorless requirement', () => {
        const state = playOneMove(oneFire, basicInHand);

        expect(state.field.creatures[0]).to.have.length(2, 'the bot should bench instead of attacking');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('does something else when its attack is prevented', () => {
        const state = playOneMove(twoFire, basicInHand, withPassive({
            type: 'prevent-attack',
            target: { player: 'opponent', position: 'active' },
            duration: { type: 'until-end-of-next-turn' },
        }, 1));

        expect(state.field.creatures[0]).to.have.length(2);
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('does something else when a cost increase makes its attack unaffordable', () => {
        const state = playOneMove(twoFire, basicInHand, withPassive({
            type: 'attack-energy-cost-modifier',
            energyType: 'fire',
            amount: { type: 'constant', value: 1 },
            target: { player: 'opponent' },
            duration: { type: 'until-end-of-next-turn' },
        }, 1));

        expect(state.field.creatures[0]).to.have.length(2);
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('attacks when a cost reduction makes its attack affordable', () => {
        const state = playOneMove(
            StateBuilder.withCreatures(0, 'double-cost-creature'),
            StateBuilder.withEnergy('double-cost-creature-0', { fire: 1 }),
            withPassive({
                type: 'attack-energy-cost-modifier',
                energyType: 'fire',
                amount: { type: 'constant', value: -1 },
                target: { player: 'opponent' },
                duration: { type: 'until-end-of-next-turn' },
            }, 1),
        );

        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('skips a prevented card type and plays another card', () => {
        const state = playOneMove(
            StateBuilder.withHand(0, [{ templateId: 'draw-supporter', type: 'supporter' }, { templateId: 'draw-item', type: 'item' }]),
            withPassive({
                type: 'prevent-playing',
                cardTypes: [ 'supporter' ],
                target: 'opponent',
                duration: { type: 'until-end-of-next-turn' },
            }, 1),
        );

        expect(state.hand[0].map(card => card.templateId)).to.have.members([ 'draw-supporter', 'basic-creature' ], 'the item should have been played for a card');
        expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ 'draw-item' ]);
    });
});

describe('Default bot strategy', () => {
    it('plays its cards and still attacks in the same turn', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'hitter'),
            StateBuilder.withEnergy('hitter-0', { fire: 1 }),
            StateBuilder.withHand(0, [{ templateId: 'basic-creature' }, { templateId: 'draw-supporter', type: 'supporter' }]),
        );

        expect(state.field.creatures[0]).to.have.length.of.at.least(2);
        expect(state.discard[0].map(card => card.templateId)).to.include('draw-supporter');
        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('gives energy to the bench once the active creature can pay for its best attack', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'hitter', [ 'two-attacks' ]),
            StateBuilder.withEnergy('hitter-0', { fire: 1 }),
            StateBuilder.withCurrentEnergy(0, 'fire'),
        );

        expect(energyOn(state, 'hitter-0')).to.equal(1);
        expect(energyOn(state, 'two-attacks-0-0')).to.equal(1);
    });

    it('keeps powering the active creature toward its best attack', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'two-attacks', [ 'hitter' ]),
            StateBuilder.withEnergy('two-attacks-0', { fire: 1 }),
            StateBuilder.withCurrentEnergy(0, 'fire'),
        );

        expect(energyOn(state, 'two-attacks-0')).to.equal(2);
        expect(state.field.creatures[1][0].damageTaken).to.equal(50);
    });

    it('gives energy the active creature can not use to the bench', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'water-hitter', [ 'hitter' ]),
            StateBuilder.withCurrentEnergy(0, 'fire'),
        );

        expect(energyOn(state, 'water-hitter-0')).to.equal(0);
        expect(energyOn(state, 'hitter-0-0')).to.equal(1);
    });

    it('uses the strongest attack it can pay for', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'two-attacks'),
            StateBuilder.withEnergy('two-attacks-0', { fire: 2 }),
        );

        expect(state.field.creatures[1][0].damageTaken).to.equal(50);
    });

    it('retreats a creature that can not deal damage for one that can', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'singer', [ 'hitter' ]),
            StateBuilder.withEnergy('hitter-0-0', { fire: 1 }),
        );

        expect(state.field.creatures[0][0].evolutionStack[0].templateId).to.equal('hitter');
        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('swaps a weak creature for a stronger one when retreating is free', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'weak-hitter', [ 'hitter' ]),
            StateBuilder.withEnergy('hitter-0-0', { fire: 1 }),
        );

        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('attaches the energy needed to retreat', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'heavy-singer', [ 'hitter' ]),
            StateBuilder.withEnergy('hitter-0-0', { fire: 1 }),
            StateBuilder.withCurrentEnergy(0, 'fire'),
        );

        expect(state.field.creatures[0][0].evolutionStack[0].templateId).to.equal('hitter');
        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('stays and ends its turn when retreating is prevented', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'singer', [ 'hitter' ]),
            StateBuilder.withEnergy('hitter-0-0', { fire: 1 }),
            withPassive({ type: 'retreat-prevention', target: { player: 'self', position: 'active' }, duration: { type: 'until-end-of-next-turn' }}),
        );

        expect(state.turn).to.equal(1);
        expect(state.field.creatures[0][0].evolutionStack[0].templateId).to.equal('singer');
    });

    it('retreats for free when a conditional modifier removes the cost', () => {
        const state = playBots(turnPassed,
            StateBuilder.withCreatures(0, 'heavy-singer', [ 'hitter' ]),
            StateBuilder.withEnergy('hitter-0-0', { fire: 1 }),
            withPassive({
                type: 'retreat-cost-modification',
                operation: 'decrease',
                amount: {
                    type: 'comparison',
                    left: { type: 'count', countType: 'field', criteria: { player: 'self', location: 'field' }},
                    operator: '>',
                    right: { type: 'constant', value: 1 },
                    trueValue: { type: 'constant', value: 99 },
                    falseValue: { type: 'constant', value: 0 },
                },
                target: { player: 'self', position: 'active' },
                duration: { type: 'while-in-play' },
            }),
        );

        expect(state.field.creatures[1][0].damageTaken).to.equal(30);
    });

    it('sends out the creature that can attack after a knockout', () => {
        const promoted = (state: ControllerState<Controllers>) => state.field.creatures[1].length === 2;
        const state = playBots(promoted,
            StateBuilder.withCreatures(0, 'two-attacks'),
            StateBuilder.withEnergy('two-attacks-0', { fire: 2 }),
            StateBuilder.withCreatures(1, 'basic-creature', [ 'singer', 'hitter' ]),
            StateBuilder.withEnergy('hitter-1-1', { fire: 1 }),
            StateBuilder.withDamage('basic-creature-1', 50),
        );

        expect(state.field.creatures[1][0].evolutionStack[0].templateId).to.equal('hitter');
    });
});
