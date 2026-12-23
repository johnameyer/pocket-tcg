import { expect } from 'chai';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { runTestGame } from '../../../helpers/test-helpers.js';
import { CreatureData } from '../../../../src/repository/card-types.js';
import { ModifierEffect } from '../../../../src/repository/effect-types.js';
import { MockCardRepository } from '../../../mock-repository.js';
import { constant, damageOn, passiveAbility, testCreature, whileInPlay } from '../../../helpers/card-fixtures.js';

describe('Damage Reduction Effect', () => {
    // The reduction every defender below shares: the opponent's damage to the active is reduced by 20
    type DamageReduction = Extract<ModifierEffect, { type: 'damage-reduction' }>;
    const reduceBy20 = (target: DamageReduction['target']): DamageReduction => ({
        type: 'damage-reduction',
        amount: constant(20),
        damageSource: { player: 'opponent' },
        target,
        duration: whileInPlay,
    });
    const defender = (templateId: string, overrides: Partial<CreatureData>, abilityName: string, modifier: DamageReduction) => testCreature(templateId, {
        type: 'metal',
        weakness: 'water',
        ability: passiveAbility(abilityName, modifier),
        ...overrides,
    });
    const active = { player: 'self', position: 'active' } as const;
    const retreatCost3 = { ...active, fieldCriteria: { cardCriteria: { retreatCost: { min: 3 }}}} as const;

    const testRepository = new MockCardRepository({
        creatures: {
            'defensive-creature': defender('defensive-creature', {
                retreatCost: 2,
                attacks: [{ name: 'Steel Strike', damage: 30, energyRequirements: [{ type: 'metal', amount: 2 }] }],
            }, 'Steel Armor', reduceBy20(active)),
            'high-hp-defensive-creature': defender('high-hp-defensive-creature', {
                name: 'High HP Defensive Creature',
                maxHp: 180,
                retreatCost: 3,
                attacks: [{ name: 'Heavy Strike', damage: 40, energyRequirements: [{ type: 'metal', amount: 3 }] }],
            }, 'Reinforced Armor', reduceBy20(active)),
            'variable-defense-creature': defender('variable-defense-creature', {
                maxHp: 90,
                type: 'fighting',
                weakness: 'psychic',
                attacks: [{ name: 'Counter', damage: 20, energyRequirements: [{ type: 'fighting', amount: 1 }] }],
            }, 'Adaptive Defense', { ...reduceBy20(active), amount: { type: 'player-context-resolved', source: 'current-points', playerContext: 'self' }}),
            'high-hp-creature': testCreature('high-hp-creature', {
                name: 'High HP Creature',
                maxHp: 140,
                type: 'fighting',
                weakness: 'psychic',
                retreatCost: 3,
                attacks: [
                    { name: 'Heavy Blow', damage: 60, energyRequirements: [{ type: 'fighting', amount: 2 }] },
                    { name: 'Mega Punch', damage: 150, energyRequirements: [{ type: 'fighting', amount: 4 }] },
                ],
            }),
            // Only defends when its own retreat cost is at least 3
            'criteria-defensive-creature': defender('criteria-defensive-creature', {
                retreatCost: 3,
                attacks: [{ name: 'Steel Strike', damage: 30, energyRequirements: [{ type: 'metal', amount: 2 }] }],
            }, 'Weight Armor', reduceBy20(retreatCost3)),
            'criteria-defensive-creature-low': defender('criteria-defensive-creature-low', {
                retreatCost: 2,
                attacks: [{ name: 'Steel Strike', damage: 30, energyRequirements: [{ type: 'metal', amount: 2 }] }],
            }, 'Weight Armor', reduceBy20(retreatCost3)),
            // Only defends against ex attackers
            'source-filter-defender': defender('source-filter-defender', {
                retreatCost: 2,
                attacks: [{ name: 'Guard Hit', damage: 20, energyRequirements: [{ type: 'metal', amount: 1 }] }],
            }, 'Ex Shield', { ...reduceBy20(active), damageSource: { player: 'opponent', fieldCriteria: { cardCriteria: { attributes: { ex: true }}}}}),
            'ex-attacker': testCreature('ex-attacker', {
                name: 'EX Attacker',
                maxHp: 130,
                type: 'fighting',
                weakness: 'psychic',
                retreatCost: 2,
                attributes: { ex: true },
                attacks: [{ name: 'Ex Punch', damage: 60, energyRequirements: [{ type: 'fighting', amount: 2 }] }],
            }),
        },
    });

    it('should reduce damage by 20 during opponent turn (basic operation)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                // TODO remove from pocket-tcg entirely
                StateBuilder.withCreatures(0, 'high-hp-creature'), // Strong attacker
                StateBuilder.withCreatures(1, 'defensive-creature'), // Has damage reduction
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(40, 'Should deal 40 damage (60 base - 20 reduction)');
    });

    it('should reduce different amounts (variable based on points)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'variable-defense-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                (state) => {
                    state.points = [ 0, 2 ]; // Player 1 has 2 points for reduction
                },
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(18, 'Should deal 18 damage (20 base - 2 points reduction)');
    });

    it('should cap reduction at damage dealt (no negative damage)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                // TODO remove from pocket-tcg entirely
                StateBuilder.withCreatures(0, 'basic-creature'), // 20 damage attack
                StateBuilder.withCreatures(1, 'defensive-creature'), // 20 damage reduction
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(0, 'Should deal 0 damage (reduction equals attack)');
    });

    it('should not reduce damage when no reduction effect is present', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'), // No damage reduction
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(20, 'Should deal full damage (no reduction)');
    });

    it('should work with high damage attacks', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(1) ], // Use stronger attack
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-hp-creature'),
                StateBuilder.withCreatures(1, 'high-hp-defensive-creature'),
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 4 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(130, 'Should deal 130 damage (150 base - 20 reduction)');
    });

    it('should apply reduction only when target card criteria match', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-hp-creature'),
                StateBuilder.withCreatures(1, 'criteria-defensive-creature'),
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(40, 'Should apply reduction when defender matches retreatCost criteria');
    });

    it('should not apply reduction when target card criteria do not match', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-hp-creature'),
                StateBuilder.withCreatures(1, 'criteria-defensive-creature-low'),
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(60, 'Should not reduce when defender fails retreatCost criteria');
    });

    it('should apply reduction only when damage source criteria match', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'ex-attacker'),
                StateBuilder.withCreatures(1, 'source-filter-defender'),
                StateBuilder.withEnergy('ex-attacker-0', { fighting: 2 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(40, 'Should reduce damage from EX attackers');
    });

    it('should not apply reduction when damage source criteria do not match', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-hp-creature'),
                StateBuilder.withCreatures(1, 'source-filter-defender'),
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(damageOn(state, 1)).to.equal(60, 'Should not reduce damage from non-EX attackers');
    });
});
