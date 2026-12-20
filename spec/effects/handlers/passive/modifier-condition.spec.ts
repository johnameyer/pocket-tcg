import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';
import { EffectValue } from '../../../../src/repository/effect-value-types.js';

describe('Passive modifier conditions', () => {
    // Holds while the opponent has a benched creature
    const opponentHasBench: EffectValue = { type: 'count', countType: 'field', criteria: { player: 'opponent', position: 'bench' }};

    const testRepository = new MockCardRepository({
        creatures: {
            'two-cost-attacker': {
                templateId: 'two-cost-attacker',
                name: 'Two Cost Attacker',
                maxHp: 100,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Heavy Attack', damage: 20, energyRequirements: [{ type: 'fire', amount: 2 }] }],
            },
            'sturdy-defender': {
                templateId: 'sturdy-defender',
                name: 'Sturdy Defender',
                maxHp: 200,
                type: 'water',
                weakness: 'grass',
                retreatCost: 1,
                attacks: [{ name: 'Splash', damage: 10, energyRequirements: [{ type: 'water', amount: 1 }] }],
            },
        },
        items: {
            // Your active's attacks do 30 more damage this turn while your opponent has a benched creature
            'conditional-boost-item': {
                templateId: 'conditional-boost-item',
                name: 'Conditional Boost Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'damage-boost',
                        amount: { type: 'constant', value: 30 },
                        damageSource: { player: 'self', position: 'active' },
                        target: { player: 'opponent' },
                        condition: opponentHasBench,
                        duration: { type: 'until-end-of-turn' },
                    },
                }],
            },
            // Your attacks cost 1 less energy this turn while your opponent has a benched creature
            'conditional-discount-item': {
                templateId: 'conditional-discount-item',
                name: 'Conditional Discount Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'attack-energy-cost-modifier',
                        energyType: 'fire',
                        amount: { type: 'constant', value: -1 },
                        target: { player: 'self', location: 'field' },
                        condition: opponentHasBench,
                        duration: { type: 'until-end-of-turn' },
                    },
                }],
            },
        },
    });

    const playThenAttack = (item: string, opponentBench: string[], energy: number, attackRejected = false) => runTestGame({
        actions: [
            new PlayCardResponseMessage(item, 'item'),
            attackRejected ? expectRejected(new AttackResponseMessage(0), 'Insufficient energy for attack') : new AttackResponseMessage(0),
        ],
        customRepository: testRepository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, 'two-cost-attacker'),
            StateBuilder.withCreatures(1, 'sturdy-defender', opponentBench),
            StateBuilder.withHand(0, [{ templateId: item, type: 'item' }]),
            StateBuilder.withEnergy('two-cost-attacker-0', { fire: energy }),
        ),
    }).state;

    describe('on a modifier applied while attacking', () => {
        it('applies while the condition holds', () => {
            const state = playThenAttack('conditional-boost-item', [ 'sturdy-defender' ], 2);

            expect(state.field.creatures[1][0].damageTaken).to.equal(50, 'Should deal 20 boosted by 30');
        });

        it('does not apply while the condition does not hold', () => {
            const state = playThenAttack('conditional-boost-item', [], 2);

            expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Should deal 20 without the boost');
        });
    });

    describe('on a modifier checked from a view of the game', () => {
        it('applies while the condition holds', () => {
            const state = playThenAttack('conditional-discount-item', [ 'sturdy-defender' ], 1);

            expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'The attack should go through for 1 energy');
        });

        it('does not apply while the condition does not hold', () => {
            const state = playThenAttack('conditional-discount-item', [], 1, true);

            expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'The attack should still need 2 energy');
        });
    });
});
