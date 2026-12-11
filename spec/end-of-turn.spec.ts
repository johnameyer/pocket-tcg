import { expect } from 'chai';
import { AttackResponseMessage, PlayCardResponseMessage } from '../src/messages/response/index.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository, mockRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    supporters: {
        'turn-boost': {
            templateId: 'turn-boost',
            name: 'Turn Boost',
            effects: [{
                type: 'passive',
                modifier: {
                    type: 'damage-boost',
                    amount: { type: 'constant', value: 20 },
                    damageSource: { player: 'self', position: 'active' },
                    target: { player: 'opponent', position: 'active' },
                    duration: { type: 'until-end-of-turn' },
                },
            }],
        },
    },
});

describe('End of a turn ended by attacking', () => {
    it('fires end-of-turn effects', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: mockRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withDamage('basic-creature-0', 40),
                StateBuilder.withTool('basic-creature-0', 'leftovers'),
            ),
        });

        expect(state.field.creatures[0][0].damageTaken).to.equal(20);
    });

    it('ends effects that only last this turn', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('turn-boost', 'supporter'), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withHand(0, [{ templateId: 'turn-boost', type: 'supporter' }]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(40);
        expect(state.effects.activePassiveEffects).to.deep.equal([]);
    });
});
