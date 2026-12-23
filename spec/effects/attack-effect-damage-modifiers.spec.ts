import { expect } from 'chai';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { SelectTargetResponseMessage } from '../../src/messages/response/select-target-response-message.js';
import { CreatureData } from '../../src/repository/card-types.js';
import { Effect } from '../../src/repository/effect-types.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

describe('Attack effect damage prevention and reduction', () => {
    const creature = (templateId: string, overrides: Partial<CreatureData>): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 200,
        type: 'colorless',
        retreatCost: 1,
        attacks: [{ name: 'Tackle', damage: 10, energyRequirements: [{ type: 'colorless', amount: 1 }] }],
        ...overrides,
    });

    const attacker = (templateId: string, damage: number, effects: Effect<'attacker' | 'defender'>[]): CreatureData => creature(templateId, {
        attacks: [{ name: 'Strike', damage, energyRequirements: [{ type: 'colorless', amount: 1 }], effects }],
    });

    const damageTo = (player: 'self' | 'opponent', amount: number): Effect<'attacker' | 'defender'> => ({
        type: 'hp',
        operation: 'damage',
        amount: { type: 'constant', value: amount },
        target: { type: 'fixed', player, position: 'active' },
    });

    const repository = new MockCardRepository({
        creatures: {
            'effect-striker': attacker('effect-striker', 0, [ damageTo('opponent', 70) ]),
            'bonus-striker': attacker('bonus-striker', 70, [ damageTo('opponent', 50) ]),
            'weak-bonus-striker': attacker('weak-bonus-striker', 10, [ damageTo('opponent', 50) ]),
            'bench-sniper': attacker('bench-sniper', 30, [{
                type: 'hp',
                operation: 'damage',
                amount: { type: 'constant', value: 30 },
                target: { type: 'all-matching', criteria: { player: 'opponent', position: 'bench' }},
            }]),
            'chosen-sniper': attacker('chosen-sniper', 0, [{
                type: 'hp',
                operation: 'damage',
                amount: { type: 'constant', value: 40 },
                target: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field' }},
            }]),
            'reckless-striker': attacker('reckless-striker', 30, [ damageTo('self', 20) ]),
            'draining-striker': attacker('draining-striker', 30, [{
                type: 'hp',
                operation: 'heal',
                amount: { type: 'constant', value: 20 },
                target: { type: 'fixed', player: 'self', position: 'active' },
            }]),
            'armored-reckless-striker': {
                ...attacker('armored-reckless-striker', 30, [ damageTo('self', 20) ]),
                ability: {
                    name: 'Armor',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'damage-reduction',
                            amount: { type: 'constant', value: 20 },
                            damageSource: { fieldCriteria: {}},
                            target: { player: 'self', position: 'active' },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            },
            'flying-defender': creature('flying-defender', {
                ability: {
                    name: 'Fly',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'prevent-damage',
                            target: { player: 'self', position: 'active' },
                            damageSource: { player: 'opponent' },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            }),
            'bench-guard': creature('bench-guard', {
                ability: {
                    name: 'Bench Guard',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'prevent-damage',
                            target: { player: 'self', position: 'bench' },
                            damageSource: { player: 'opponent' },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            }),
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
                            target: { player: 'self', location: 'field' },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            }),
            'plain-defender': creature('plain-defender', {}),
        },
    });

    const attack = (attackerId: string, defender: string, bench: string[] = [], ...followUps: SelectTargetResponseMessage[]) => runTestGame({
        actions: [ new AttackResponseMessage(0), ...followUps ],
        customRepository: repository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, attackerId),
            StateBuilder.withCreatures(1, defender, bench),
            StateBuilder.withEnergy(`${attackerId}-0`, { fire: 1 }),
        ),
    }).state;

    describe('prevention', () => {
        it('stops effect damage to the protected active creature', () => {
            const state = attack('effect-striker', 'flying-defender');

            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('stops chosen-target effect damage to the protected active creature', () => {
            const state = attack('chosen-sniper', 'flying-defender', [ 'plain-defender' ], new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 0 }]));

            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('does not stop chosen-target effect damage to an unprotected benched creature', () => {
            const state = attack('chosen-sniper', 'flying-defender', [ 'plain-defender' ], new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 1 }]));

            expect(state.field.creatures[1][1].damageTaken).to.equal(40);
        });

        it('stops effect damage to protected benched creatures', () => {
            const state = attack('bench-sniper', 'bench-guard', [ 'plain-defender', 'plain-defender' ]);

            expect(state.field.creatures[1][0].damageTaken).to.equal(30, 'Base damage to the unprotected active still applies');
            expect(state.field.creatures[1][1].damageTaken).to.equal(0);
            expect(state.field.creatures[1][2].damageTaken).to.equal(0);
        });

        it('leaves bench effect damage alone without bench protection', () => {
            const state = attack('bench-sniper', 'plain-defender', [ 'plain-defender' ]);

            expect(state.field.creatures[1][1].damageTaken).to.equal(30);
        });
    });

    describe('reduction', () => {
        it('reduces effect damage that is the whole of the attack damage', () => {
            const state = attack('effect-striker', 'armored-defender');

            expect(state.field.creatures[1][0].damageTaken).to.equal(50);
        });

        it('reduces effect damage to benched creatures', () => {
            const state = attack('bench-sniper', 'armored-defender', [ 'plain-defender' ]);

            expect(state.field.creatures[1][0].damageTaken).to.equal(10, 'Base damage to the active is reduced');
            expect(state.field.creatures[1][1].damageTaken).to.equal(10, 'Effect damage to the bench is reduced');
        });

        it('applies once to the total of base and effect damage to the same creature', () => {
            const state = attack('bonus-striker', 'armored-defender');

            expect(state.field.creatures[1][0].damageTaken).to.equal(100);
        });

        it('carries over unused reduction from base damage to effect damage', () => {
            const state = attack('weak-bonus-striker', 'armored-defender');

            expect(state.field.creatures[1][0].damageTaken).to.equal(40);
        });
    });

    describe('unaffected damage', () => {
        it('does not apply the opponent\'s protection to self-damage', () => {
            const state = attack('reckless-striker', 'flying-defender');

            expect(state.field.creatures[0][0].damageTaken).to.equal(20);
            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('does not apply the attacker\'s own reduction to self-damage', () => {
            const state = attack('armored-reckless-striker', 'plain-defender');

            expect(state.field.creatures[0][0].damageTaken).to.equal(20);
            expect(state.field.creatures[1][0].damageTaken).to.equal(30);
        });

        it('does not affect healing', () => {
            const state = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'draining-striker'),
                    StateBuilder.withCreatures(1, 'armored-defender'),
                    StateBuilder.withEnergy('draining-striker-0', { fire: 1 }),
                    StateBuilder.withDamage('draining-striker-0', 50),
                ),
            }).state;

            expect(state.field.creatures[0][0].damageTaken).to.equal(30);
            expect(state.field.creatures[1][0].damageTaken).to.equal(10);
        });
    });
});
