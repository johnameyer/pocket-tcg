import { expect } from 'chai';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { SelectActiveCardResponseMessage } from '../../src/messages/response/select-active-card-response-message.js';
import { SelectTargetResponseMessage } from '../../src/messages/response/select-target-response-message.js';
import { CreatureData } from '../../src/repository/card-types.js';
import { Effect } from '../../src/repository/effect-types.js';
import { FieldTarget } from '../../src/repository/targets/field-target.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

/**
 * Everything an attack does to a creature - its printed damage and any damage effect - is one damage model:
 * weakness (to the Defending creature), boosts, prevention, then reduction, applied once to each creature's total.
 */
describe('Attack damage model', () => {
    const creature = (templateId: string, overrides: Partial<CreatureData>): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 300,
        type: 'colorless',
        retreatCost: 1,
        attacks: [{ name: 'Tackle', damage: 10, energyRequirements: [{ type: 'colorless', amount: 1 }] }],
        ...overrides,
    });

    const fireAttacker = (templateId: string, damage: number, effects: Effect<'attacker' | 'defender'>[]): CreatureData => creature(templateId, {
        type: 'fire',
        attacks: [{ name: 'Strike', damage, energyRequirements: [{ type: 'colorless', amount: 1 }], effects }],
    });

    const damageEffect = (amount: number, target: FieldTarget<'attacker' | 'defender'>): Effect<'attacker' | 'defender'> => ({
        type: 'hp',
        operation: 'damage',
        amount: { type: 'constant', value: amount },
        target,
    });

    const opponentActive: FieldTarget<'attacker' | 'defender'> = { type: 'fixed', player: 'opponent', position: 'active' };

    const reduction = (amount: number) => ({
        name: 'Armor',
        trigger: { type: 'passive' as const },
        effects: [{
            type: 'passive' as const,
            modifier: {
                type: 'damage-reduction' as const,
                amount: { type: 'constant' as const, value: amount },
                damageSource: { player: 'opponent' as const },
                target: { player: 'self' as const, location: 'field' as const },
                duration: { type: 'while-in-play' as const },
            },
        }],
    });

    const repository = new MockCardRepository({
        creatures: {
            'printed-striker': fireAttacker('printed-striker', 70, []),
            'fixed-striker': fireAttacker('fixed-striker', 0, [ damageEffect(70, opponentActive) ]),
            'contextual-striker': fireAttacker('contextual-striker', 0, [ damageEffect(70, { type: 'contextual', reference: 'defender' }) ]),
            'resolved-striker': fireAttacker('resolved-striker', 0, [ damageEffect(70, { type: 'resolved', targets: [{ playerId: 1, fieldIndex: 0 }] }) ]),
            'chosen-striker': fireAttacker('chosen-striker', 0, [ damageEffect(70, { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field' }}) ]),
            'choosing-striker': fireAttacker('choosing-striker', 30, [ damageEffect(70, { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field' }}) ]),
            'conditional-choosing-striker': fireAttacker('conditional-choosing-striker', 30, [{
                type: 'conditional-delegation',
                condition: { type: 'count', countType: 'damage', fieldCriteria: { player: 'opponent', position: 'active' }},
                trueEffects: [],
                falseEffects: [ damageEffect(70, { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field' }}) ],
            }]),
            'split-striker': fireAttacker('split-striker', 30, [ damageEffect(20, opponentActive), damageEffect(20, { type: 'contextual', reference: 'defender' }) ]),
            'conditional-striker': fireAttacker('conditional-striker', 50, [{
                type: 'conditional-delegation',
                condition: { type: 'count', countType: 'damage', fieldCriteria: { player: 'opponent', position: 'active' }},
                trueEffects: [ damageEffect(30, opponentActive) ],
                falseEffects: [],
            }]),
            'bench-striker': fireAttacker('bench-striker', 0, [ damageEffect(40, { type: 'all-matching', criteria: { player: 'opponent', position: 'bench' }}) ]),
            'plain-defender': creature('plain-defender', {}),
            'weak-defender': creature('weak-defender', { weakness: 'fire' }),
            'fragile-defender': creature('fragile-defender', {
                maxHp: 60,
                weakness: 'fire',
                ability: {
                    name: 'Last Stand',
                    trigger: { type: 'before-knockout' },
                    effects: [{ type: 'hp', operation: 'damage', amount: { type: 'constant', value: 10 }, target: { type: 'contextual', reference: 'attacker' }}],
                },
            }),
            'armored-defender': creature('armored-defender', { ability: reduction(20) }),
            'weak-armored-defender': creature('weak-armored-defender', { weakness: 'fire', ability: reduction(20) }),
            'flying-defender': creature('flying-defender', {
                weakness: 'fire',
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
        },
        tools: {
            'spiked-helmet': {
                templateId: 'spiked-helmet',
                name: 'Spiked Helmet',
                trigger: { type: 'damaged' },
                effects: [{ type: 'hp', operation: 'damage', amount: { type: 'constant', value: 10 }, target: { type: 'contextual', reference: 'attacker' }}],
            },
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
    });

    describe('damage to the Defending creature', () => {
        for (const striker of [ 'printed-striker', 'fixed-striker', 'contextual-striker', 'resolved-striker' ]) {
            it(`treats ${striker}'s damage as attack damage: weakness applies even with no printed damage`, () => {
                expect(attack(striker, 'weak-defender').state.field.creatures[1][0].damageTaken).to.equal(70 + 20);
            });

            it(`applies reduction to ${striker}'s damage`, () => {
                expect(attack(striker, 'armored-defender').state.field.creatures[1][0].damageTaken).to.equal(70 - 20);
            });

            it(`applies weakness then reduction to ${striker}'s damage`, () => {
                expect(attack(striker, 'weak-armored-defender').state.field.creatures[1][0].damageTaken).to.equal(70 + 20 - 20);
            });

            it(`applies prevention to ${striker}'s damage`, () => {
                expect(attack(striker, 'flying-defender').state.field.creatures[1][0].damageTaken).to.equal(0);
            });
        }

        it('treats a chosen target that is the Defending creature the same way', () => {
            const choose = new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 0 }]);

            expect(attack('chosen-striker', 'weak-defender', [ 'plain-defender' ], choose).state.field.creatures[1][0].damageTaken).to.equal(70 + 20);
            expect(attack('chosen-striker', 'armored-defender', [ 'plain-defender' ], choose).state.field.creatures[1][0].damageTaken).to.equal(70 - 20);
            expect(attack('chosen-striker', 'flying-defender', [ 'plain-defender' ], choose).state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('adds weakness once and reduces once however many parts the damage comes in', () => {
            // 30 printed + 20 + 20 effect damage
            expect(attack('split-striker', 'weak-defender').state.field.creatures[1][0].damageTaken).to.equal(70 + 20);
            expect(attack('split-striker', 'armored-defender').state.field.creatures[1][0].damageTaken).to.equal(70 - 20);
            expect(attack('split-striker', 'weak-armored-defender').state.field.creatures[1][0].damageTaken).to.equal(70 + 20 - 20);
        });

        it('triggers when-damaged effects once for the attack and reports its full damage', () => {
            const { state, messages } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'split-striker'),
                    StateBuilder.withCreatures(1, 'weak-defender'),
                    StateBuilder.withEnergy('split-striker-0', { fire: 1 }),
                    StateBuilder.withTool('weak-defender-1', 'spiked-helmet'),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(10);
            // Reported once (to each player), with the whole of the damage
            expect(new Set(messages.filter(message => message.includes('used Strike')))).to.have.length(1);
            expect(messages.find(message => message.includes('used Strike'))).to.include('for 90 damage!');
        });
    });

    describe('damage handed on by an effect', () => {
        const attackDamaged = (defender: string, damage: number) => runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'conditional-striker'),
                StateBuilder.withCreatures(1, defender),
                StateBuilder.withEnergy('conditional-striker-0', { fire: 1 }),
                StateBuilder.withDamage(`${defender}-1`, damage),
            ),
        }).state.field.creatures[1][0].damageTaken;

        it('is judged against the state before the attack and gets weakness once', () => {
            expect(attackDamaged('weak-defender', 0)).to.equal(50 + 20);
            expect(attackDamaged('weak-defender', 10)).to.equal(10 + 50 + 30 + 20);
        });

        it('is reduced once with the rest of the attack\'s damage', () => {
            expect(attackDamaged('armored-defender', 10)).to.equal(10 + 50 + 30 - 20);
        });
    });

    describe('damage to other creatures', () => {
        it('gives a benched creature no weakness, but still prevention and reduction by their own scope', () => {
            const weak = attack('bench-striker', 'plain-defender', [ 'weak-defender' ]).state;
            expect(weak.field.creatures[1][1].damageTaken).to.equal(40);
            expect(weak.field.creatures[1][0].damageTaken).to.equal(0);

            const armored = attack('bench-striker', 'plain-defender', [ 'weak-armored-defender' ]).state;
            expect(armored.field.creatures[1][1].damageTaken).to.equal(40 - 20);
        });

        it('does not add weakness to a chosen benched creature', () => {
            const choose = new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 1 }]);

            expect(attack('chosen-striker', 'plain-defender', [ 'weak-defender' ], choose).state.field.creatures[1][1].damageTaken).to.equal(70);
        });
    });

    describe('damage to a creature the player chooses', () => {
        const choose = (fieldIndex: number) => new SelectTargetResponseMessage([{ playerId: 1, fieldIndex }]);
        const helmetOnDefender = (defender: string) => StateBuilder.withTool(`${defender}-1`, 'spiked-helmet');

        const choosingAttack = (striker: string, defender: string, bench: string[], fieldIndex: number, ...customizers: ReturnType<typeof StateBuilder.withTool>[]) => runTestGame({
            actions: [ new AttackResponseMessage(0), choose(fieldIndex) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, striker),
                StateBuilder.withCreatures(1, defender, bench),
                StateBuilder.withEnergy(`${striker}-0`, { fire: 1 }),
                ...customizers,
            ),
        });

        it('waits for the choice before any of the attack\'s damage lands', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'choosing-striker'),
                    StateBuilder.withCreatures(1, 'weak-defender', [ 'plain-defender' ]),
                    StateBuilder.withEnergy('choosing-striker-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
            expect(state.field.creatures[1][1].damageTaken).to.equal(0);
        });

        it('joins the printed damage in one landing on the Defending creature: weakness once, when-damaged once', () => {
            const { state, messages } = choosingAttack('choosing-striker', 'weak-defender', [ 'plain-defender' ], 0, helmetOnDefender('weak-defender'));

            expect(state.field.creatures[1][0].damageTaken).to.equal(30 + 70 + 20);
            expect(state.field.creatures[0][0].damageTaken).to.equal(10);
            expect(new Set(messages.filter(message => message.includes('used Strike')))).to.have.length(1);
            expect(messages.find(message => message.includes('used Strike'))).to.include('for 120 damage!');
        });

        it('lands on a chosen benched creature without weakness, leaving the Defending creature with the printed damage and its weakness', () => {
            const { state } = choosingAttack('choosing-striker', 'weak-defender', [ 'weak-defender' ], 1);

            expect(state.field.creatures[1][0].damageTaken).to.equal(30 + 20);
            expect(state.field.creatures[1][1].damageTaken).to.equal(70);
        });

        it('applies reduction to the chosen target', () => {
            expect(choosingAttack('choosing-striker', 'plain-defender', [ 'armored-defender' ], 1).state.field.creatures[1][1].damageTaken).to.equal(70 - 20);
            expect(choosingAttack('choosing-striker', 'weak-armored-defender', [ 'plain-defender' ], 0).state.field.creatures[1][0].damageTaken).to.equal(30 + 70 + 20 - 20);
        });

        it('applies prevention to the chosen target together with the printed damage', () => {
            expect(choosingAttack('choosing-striker', 'flying-defender', [ 'plain-defender' ], 0).state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('processes a knockout of the chosen creature once, awarding its points once', () => {
            const { state } = choosingAttack('choosing-striker', 'plain-defender', [ 'fragile-defender' ], 1);

            // Last Stand hits the attacker once, and the knockout is worth one point
            expect(state.field.creatures[0][0].damageTaken).to.equal(10);
            expect(state.points[0]).to.equal(1);
            expect(state.field.creatures[1]).to.have.length(1);
        });

        it('processes a knockout of the Defending creature by printed and chosen damage together once', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), choose(0), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'choosing-striker'),
                    StateBuilder.withCreatures(1, 'fragile-defender', [ 'plain-defender' ]),
                    StateBuilder.withEnergy('choosing-striker-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(10);
            expect(state.points[0]).to.equal(1);
        });

        it('lands with the rest of the damage when the choice comes from an effect handed on by another', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), choose(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'conditional-choosing-striker'),
                    StateBuilder.withCreatures(1, 'weak-defender', [ 'plain-defender' ]),
                    StateBuilder.withEnergy('conditional-choosing-striker-0', { fire: 1 }),
                    helmetOnDefender('weak-defender'),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(30 + 70 + 20);
            expect(state.field.creatures[0][0].damageTaken).to.equal(10);
        });
    });

    describe('settling an attack', () => {
        it('is engine-internal: card data cannot declare the settle-attack effect', () => {
            const declared: CreatureData = creature('declares-settle', {
                attacks: [{
                    name: 'Sneaky',
                    damage: 0,
                    energyRequirements: [],
                    // @ts-expect-error settle-attack is an InternalEffect, not an Effect a card can declare
                    effects: [{ type: 'settle-attack', attackerName: 'declares-settle', attackName: 'Sneaky' }],
                }],
            });

            expect(declared.attacks).to.have.length(1);
        });
    });
});
