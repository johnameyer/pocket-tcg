import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { EvolveResponseMessage } from '../../../../src/messages/response/evolve-response-message.js';
import { RetreatResponseMessage } from '../../../../src/messages/response/retreat-response-message.js';
import { SelectActiveCardResponseMessage } from '../../../../src/messages/response/select-active-card-response-message.js';
import { UseAbilityResponseMessage } from '../../../../src/messages/response/use-ability-response-message.js';
import { CreatureData } from '../../../../src/repository/card-types.js';
import { ModifierEffect } from '../../../../src/repository/effect-types.js';
import { Controllers } from '../../../../src/controllers/controllers.js';
import { getCurrentTemplateId } from '../../../../src/utils/field-card-utils.js';
import { getEffectiveMaxHp } from '../../../../src/utils/effective-hp.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';

describe('Passive effects targeting the creature with the ability', () => {
    const creature = (templateId: string, name: string, modifier?: ModifierEffect, overrides: Partial<CreatureData> = {}): CreatureData => ({
        templateId,
        name,
        maxHp: 200,
        type: 'water',
        weakness: 'grass',
        retreatCost: 2,
        attacks: [{ name: 'Splash', damage: 20, energyRequirements: [{ type: 'water', amount: 1 }] }],
        ...(modifier && { ability: { name: 'Own Ability', trigger: { type: 'passive' }, effects: [{ type: 'passive', modifier }] }}),
        ...overrides,
    });

    const whileInPlay = { type: 'while-in-play' } as const;
    const guard: ModifierEffect = { type: 'damage-reduction', amount: { type: 'constant', value: 20 }, damageSource: {}, target: { isSource: true }, duration: whileInPlay };
    const cape: ModifierEffect = { type: 'hp-bonus', amount: { type: 'constant', value: 40 }, target: { isSource: true }, duration: whileInPlay };
    const boost: ModifierEffect = { type: 'damage-boost', amount: { type: 'constant', value: 30 }, damageSource: { isSource: true }, target: { player: 'opponent' }, duration: whileInPlay };
    // Takes -40 damage while it has no damage on it
    const pristine: ModifierEffect = {
        type: 'damage-reduction',
        amount: {
            type: 'comparison',
            left: { type: 'count', countType: 'damage', fieldCriteria: { isSource: true }},
            operator: '==',
            right: { type: 'constant', value: 0 },
            trueValue: { type: 'constant', value: 40 },
            falseValue: { type: 'constant', value: 0 },
        },
        damageSource: {},
        target: { isSource: true },
        duration: whileInPlay,
    };
    // While it is on the bench, the active's retreat cost is 1 less
    const lookout: ModifierEffect = {
        type: 'retreat-cost-modification',
        operation: 'decrease',
        amount: {
            type: 'comparison',
            left: { type: 'count', countType: 'field', criteria: { isSource: true, position: 'bench' }},
            operator: '>',
            right: { type: 'constant', value: 0 },
            trueValue: { type: 'constant', value: 1 },
            falseValue: { type: 'constant', value: 0 },
        },
        target: { player: 'self', position: 'active' },
        duration: whileInPlay,
    };

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain', 'Plain'),
            guard: creature('guard', 'Guard', guard),
            caped: creature('caped', 'Caped', cape, { maxHp: 100, retreatCost: 1 }),
            'caped-evolved': creature('caped-evolved', 'Caped Evolved', cape, { maxHp: 150, previousStageName: 'Caped' }),
            'plain-evolved': creature('plain-evolved', 'Plain Evolved', undefined, { maxHp: 150, previousStageName: 'Caped' }),
            striker: creature('striker', 'Striker', boost),
            pristine: creature('pristine', 'Pristine', pristine),
            lookout: creature('lookout', 'Lookout', lookout),
            rallier: creature('rallier', 'Rallier', undefined, {
                maxHp: 100,
                ability: { name: 'Rally', trigger: { type: 'manual', unlimited: false }, effects: [{ type: 'passive', modifier: cape }] },
            }),
        },
    });

    const maxHp = (state: ControllerState<Controllers>, playerId: number, fieldIndex: number) => getEffectiveMaxHp(
        repository, state.effects.activePassiveEffects, state.energy.attachedEnergyByInstance, state.field.creatures[playerId][fieldIndex], playerId, fieldIndex,
    );

    // Player 0's 'high-hp-creature' attacks for 60
    const attackFor60 = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'high-hp-creature'),
        StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
    );

    describe('damage reduction', () => {
        it('should reduce damage to the creature with the ability while it is active', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(attackFor60, StateBuilder.withCreatures(1, 'guard', [ 'plain' ])),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(40);
        });

        it('should not reduce damage to the active while the creature with the ability is benched', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(attackFor60, StateBuilder.withCreatures(1, 'plain', [ 'guard' ])),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(60);
        });

        it('should reduce damage once when two creatures with the ability are in play', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(attackFor60, StateBuilder.withCreatures(1, 'guard', [ 'guard' ])),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(40);
        });

        it('should evaluate the amount against the creature with the ability, not the attacker', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    attackFor60,
                    StateBuilder.withCreatures(1, 'pristine'),
                    StateBuilder.withDamage('pristine-1', 10),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(70, 'A damaged creature should take the full 60');
        });

        it('should apply an amount that depends on the creature with the ability', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(attackFor60, StateBuilder.withCreatures(1, 'pristine')),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
        });
    });

    describe('damage boost', () => {
        it('should boost attacks used by the creature with the ability', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'striker', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('striker-0', { water: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(50);
        });

        it('should not boost attacks used by another creature while the one with the ability is benched', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'striker' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('plain-0', { water: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
        });
    });

    describe('hp bonus', () => {
        it('should follow the creature with the ability to the bench when it retreats', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'caped', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('caped-0', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('plain', 'Should have retreated');
            expect(maxHp(state, 0, 0)).to.equal(200, 'The new active should not get the bonus');
            expect(maxHp(state, 0, 1)).to.equal(140, 'The benched creature with the ability should keep the bonus');
        });

        it('should keep applying once after the creature evolves into one with the same ability', () => {
            const { state } = runTestGame({
                actions: [ new EvolveResponseMessage('caped-evolved', 0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'caped', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withTurnNumber(5),
                    StateBuilder.withHand(0, [{ templateId: 'caped-evolved' }]),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('caped-evolved', 'Should have evolved');
            expect(maxHp(state, 0, 0)).to.equal(190);
            expect(maxHp(state, 0, 1)).to.equal(200);
        });

        it('should stop applying after the creature evolves into one without the ability', () => {
            const { state } = runTestGame({
                actions: [ new EvolveResponseMessage('plain-evolved', 0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'caped', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withTurnNumber(5),
                    StateBuilder.withHand(0, [{ templateId: 'plain-evolved' }]),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('plain-evolved', 'Should have evolved');
            expect(maxHp(state, 0, 0)).to.equal(150);
        });

        it('should stop applying once the creature with the ability is knocked out', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    attackFor60,
                    StateBuilder.withCreatures(1, 'caped', [ 'plain' ]),
                    StateBuilder.withDamage('caped-1', 90),
                ),
            });

            expect(state.points[0]).to.equal(1, 'Should have knocked out the creature with the ability');
            expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('plain');
            expect(maxHp(state, 1, 0)).to.equal(200);
            expect(state.effects.activePassiveEffects.map(effect => effect.effectName)).to.not.include('Caped\'s Own Ability');
        });
    });

    describe('manual ability', () => {
        it('should apply only to the creature that used the ability', () => {
            const { state } = runTestGame({
                actions: [ new UseAbilityResponseMessage(1) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'rallier', 'rallier' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                ),
            });

            expect(state.effects.activePassiveEffects.map(effect => effect.effectName)).to.include('Rallier\'s Rally', 'Should have used the ability');
            expect(maxHp(state, 0, 1)).to.equal(140, 'The creature that used the ability should get the bonus');
            expect(maxHp(state, 0, 0)).to.equal(200, 'The active should not get the bonus');
            expect(maxHp(state, 0, 2)).to.equal(100, 'The other creature with the ability should not get the bonus');
        });
    });

    describe('retreat cost', () => {
        it('should apply a value counting the creature with the ability while it is benched', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'lookout' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('plain-0', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('lookout', 'Should have retreated for the reduced cost of 1');
        });

        it('should not apply a value counting the creature with the ability while it is active', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'lookout', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('lookout-0', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('lookout', 'Should not have retreated');
            expect(state.energy.attachedEnergyByInstance['lookout-0'].water).to.equal(1, 'Should not have paid any energy');
        });
    });
});
