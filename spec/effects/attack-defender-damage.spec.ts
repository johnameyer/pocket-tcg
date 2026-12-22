import { expect } from 'chai';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { CreatureData } from '../../src/repository/card-types.js';
import { Effect } from '../../src/repository/effect-types.js';
import { EffectValue } from '../../src/repository/effect-value-types.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

describe('Attack effect damage to the defender', () => {
    const creature = (templateId: string, overrides: Partial<CreatureData>): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 200,
        type: 'darkness',
        retreatCost: 1,
        attacks: [{ name: 'Tackle', damage: 10, energyRequirements: [{ type: 'colorless', amount: 1 }] }],
        ...overrides,
    });

    const attacker = (templateId: string, damage: number, effects: Effect<'attacker' | 'defender'>[]): CreatureData => creature(templateId, {
        attacks: [{ name: 'Strike', damage, energyRequirements: [{ type: 'colorless', amount: 1 }], effects }],
    });

    // "If your opponent's Active creature has damage on it, this attack does 50 more damage."
    const moreIfDefenderDamaged: EffectValue = {
        type: 'comparison',
        left: { type: 'count', countType: 'damage', fieldCriteria: { player: 'opponent', position: 'active' }},
        operator: '>',
        right: { type: 'constant', value: 0 },
        trueValue: { type: 'constant', value: 50 },
        falseValue: { type: 'constant', value: 0 },
    };

    const repository = new MockCardRepository({
        creatures: {
            'merciless-striker': attacker('merciless-striker', 70, [{
                type: 'hp',
                operation: 'damage',
                amount: moreIfDefenderDamaged,
                target: { type: 'fixed', player: 'opponent', position: 'active' },
            }]),
            'contextual-merciless-striker': attacker('contextual-merciless-striker', 70, [{
                type: 'hp',
                operation: 'damage',
                amount: moreIfDefenderDamaged,
                target: { type: 'contextual', reference: 'defender' },
            }]),
            'effect-only-striker': attacker('effect-only-striker', 0, [{
                type: 'hp',
                operation: 'damage',
                amount: { type: 'constant', value: 70 },
                target: { type: 'fixed', player: 'opponent', position: 'active' },
            }]),
            'spread-striker': attacker('spread-striker', 70, [{
                type: 'hp',
                operation: 'damage',
                amount: { type: 'constant', value: 20 },
                target: { type: 'all-matching', criteria: { player: 'opponent', position: 'bench' }},
            }]),
            'plain-defender': creature('plain-defender', {}),
            'weak-defender': creature('weak-defender', { weakness: 'darkness' }),
            'armored-defender': creature('armored-defender', {
                ability: {
                    name: 'Armor',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'damage-reduction',
                            amount: { type: 'constant', value: 20 },
                            damageSource: { player: 'opponent' },
                            target: { player: 'self', position: 'active' },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            }),
        },
        tools: {
            'spiked-helmet': {
                templateId: 'spiked-helmet',
                name: 'Spiked Helmet',
                trigger: { type: 'damaged' },
                effects: [{
                    type: 'hp',
                    operation: 'damage',
                    amount: { type: 'constant', value: 20 },
                    target: { type: 'contextual', reference: 'attacker' },
                }],
            },
        },
    });

    const attack = (attackerId: string, defender: string, defenderDamage: number, bench: string[] = []) => runTestGame({
        actions: [ new AttackResponseMessage(0) ],
        customRepository: repository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, attackerId),
            StateBuilder.withCreatures(1, defender, bench),
            StateBuilder.withEnergy(`${attackerId}-0`, { darkness: 1 }),
            StateBuilder.withDamage(`${defender}-1`, defenderDamage),
        ),
    }).state;

    describe('conditions on the defender', () => {
        it('does not add the bonus against an undamaged defender', () => {
            const state = attack('merciless-striker', 'plain-defender', 0);

            expect(state.field.creatures[1][0].damageTaken).to.equal(70);
        });

        it('adds the bonus against an already damaged defender', () => {
            const state = attack('merciless-striker', 'plain-defender', 10);

            expect(state.field.creatures[1][0].damageTaken).to.equal(10 + 70 + 50);
        });

        it('treats a contextual defender target the same way', () => {
            expect(attack('contextual-merciless-striker', 'plain-defender', 0).field.creatures[1][0].damageTaken).to.equal(70);
            expect(attack('contextual-merciless-striker', 'plain-defender', 10).field.creatures[1][0].damageTaken).to.equal(10 + 70 + 50);
        });
    });

    describe('as part of the attack damage', () => {
        it('adds weakness once to the attack\'s total damage', () => {
            expect(attack('merciless-striker', 'weak-defender', 10).field.creatures[1][0].damageTaken).to.equal(10 + 70 + 20 + 50);
            expect(attack('effect-only-striker', 'weak-defender', 0).field.creatures[1][0].damageTaken).to.equal(70 + 20);
        });

        it('reduces the attack\'s total damage once', () => {
            const state = attack('merciless-striker', 'armored-defender', 10);

            expect(state.field.creatures[1][0].damageTaken).to.equal(10 + 70 + 50 - 20);
        });

        it('deals damage from an attack with no base damage', () => {
            const state = attack('effect-only-striker', 'plain-defender', 0);

            expect(state.field.creatures[1][0].damageTaken).to.equal(70);
        });

        it('triggers when-damaged effects once for the whole attack', () => {
            const state = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'merciless-striker'),
                    StateBuilder.withCreatures(1, 'plain-defender'),
                    StateBuilder.withEnergy('merciless-striker-0', { darkness: 1 }),
                    StateBuilder.withDamage('plain-defender-1', 10),
                    StateBuilder.withTool('plain-defender-1', 'spiked-helmet'),
                ),
            }).state;

            expect(state.field.creatures[1][0].damageTaken).to.equal(10 + 70 + 50);
            expect(state.field.creatures[0][0].damageTaken).to.equal(20);
        });

        it('still applies effect damage to other creatures after the attack', () => {
            const state = attack('spread-striker', 'plain-defender', 0, [ 'plain-defender' ]);

            expect(state.field.creatures[1][0].damageTaken).to.equal(70);
            expect(state.field.creatures[1][1].damageTaken).to.equal(20);
        });
    });
});
