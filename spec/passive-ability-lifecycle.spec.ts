import { expect } from 'chai';
import { AttackResponseMessage, EvolveResponseMessage, PlayCardResponseMessage, RetreatResponseMessage, SetupCompleteResponseMessage } from '../src/messages/response/index.js';
import { gameFactory } from '../src/game-factory.js';
import { CreatureAbility, CreatureData } from '../src/repository/card-types.js';
import { ModifierEffect } from '../src/repository/effect-types.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository, mockRepository } from './mock-repository.js';

const boost: ModifierEffect = {
    type: 'damage-boost',
    amount: { type: 'constant', value: 20 },
    damageSource: { player: 'self', position: 'active' },
    target: { player: 'opponent', position: 'active' },
    duration: { type: 'while-in-play' },
};

const rally: CreatureAbility = { name: 'Rally', trigger: { type: 'passive' }, effects: [{ type: 'passive', modifier: boost }] };

const attacker = mockRepository.getCreature('basic-creature');
const booster = (templateId: string, previousStageName?: string): CreatureData => ({ ...attacker, templateId, name: templateId, previousStageName, ability: rally });

const repository = new MockCardRepository({
    creatures: {
        'basic-creature': attacker,
        'high-hp-creature': mockRepository.getCreature('high-hp-creature'),
        'basic-booster': booster('basic-booster'),
        'evolved-booster': booster('evolved-booster', attacker.name),
        'evolved-plain': { ...attacker, templateId: 'evolved-plain', name: 'Evolved Plain', previousStageName: attacker.name },
    },
    tools: {
        'rally-tool': { templateId: 'rally-tool', name: 'Rally Tool', effects: [{ type: 'passive', modifier: boost }] },
    },
});

const board = StateBuilder.combine(
    StateBuilder.withCreatures(0, 'basic-creature'),
    StateBuilder.withCreatures(1, 'high-hp-creature'),
    StateBuilder.withTurnNumber(5),
    StateBuilder.withEnergy('basic-creature-0', { fire: 3 }),
);

describe('Passive effects as cards enter, evolve and move', () => {
    it('applies the ability of a creature that evolved into play', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('evolved-booster', 0), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                board,
                StateBuilder.withHand(0, [{ templateId: 'evolved-booster' }]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(40);
    });

    it('keeps a tool effect when its holder evolves', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('rally-tool', 'tool'), new EvolveResponseMessage('evolved-plain', 0), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                board,
                StateBuilder.withHand(0, [{ templateId: 'rally-tool', type: 'tool' }, { templateId: 'evolved-plain' }]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(40);
    });

    it('keeps a creature\'s ability after it retreats', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-booster', [ 'basic-creature' ]),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withTurnNumber(5),
                StateBuilder.withEnergy('basic-booster-0', { fire: 1 }),
                StateBuilder.withEnergy('basic-creature-0-0', { fire: 3 }),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(40);
    });

    it('registers the abilities of creatures placed during setup', () => {
        // Five cards, so the whole deck is the opening hand
        const deck = Array(5).fill('basic-booster');
        const factory = gameFactory(repository);
        const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
        const driver = factory.getGameDriver(handlers, { initialDecks: [ deck, deck ], maxHandSize: 10, maxTurns: 30 }, [ 'First', 'Second' ]);

        driver.resume();
        driver.handleEvent(0, new SetupCompleteResponseMessage('basic-booster', [ 'basic-booster' ]), undefined);

        expect(driver.getState().effects.activePassiveEffects.map(effect => effect.effectName)).to.deep.equal(Array(2).fill('basic-booster\'s Rally'));
    });
});
