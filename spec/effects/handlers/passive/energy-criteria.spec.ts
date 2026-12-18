import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { EvolveResponseMessage } from '../../../../src/messages/response/evolve-response-message.js';
import { RetreatResponseMessage } from '../../../../src/messages/response/retreat-response-message.js';
import { CreatureData } from '../../../../src/repository/card-types.js';
import { ModifierEffect } from '../../../../src/repository/effect-types.js';
import { Controllers } from '../../../../src/controllers/controllers.js';
import { getCurrentTemplateId } from '../../../../src/utils/field-card-utils.js';
import { getEffectiveMaxHp } from '../../../../src/utils/effective-hp.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';

describe('Passive effects targeting creatures with energy', () => {
    const creature = (templateId: string, name: string, overrides: Partial<CreatureData> = {}): CreatureData => ({
        templateId,
        name,
        maxHp: 200,
        type: 'water',
        weakness: 'grass',
        retreatCost: 2,
        attacks: [{ name: 'Splash', damage: 20, energyRequirements: [{ type: 'water', amount: 1 }] }],
        ...overrides,
    });
    const passive = (name: string, modifier: ModifierEffect): Partial<CreatureData> => ({
        ability: { name, trigger: { type: 'passive' }, effects: [{ type: 'passive', modifier }] },
    });

    const whileInPlay = { type: 'while-in-play' } as const;
    const withWater = { player: 'self', fieldCriteria: { hasEnergy: { water: 1 }}} as const;

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain', 'Plain'),
            sprout: creature('sprout', 'Sprout', { maxHp: 100 }),
            bloom: creature('bloom', 'Bloom', { maxHp: 150, previousStageName: 'Sprout' }),
            // Your creatures with water energy get +30 HP
            'well-spring': creature('well-spring', 'Well Spring', passive('Well', {
                type: 'hp-bonus', amount: { type: 'constant', value: 30 }, target: withWater, duration: whileInPlay,
            })),
            // Your creatures with water energy take 20 less damage
            'tide-guard': creature('tide-guard', 'Tide Guard', passive('Tide', {
                type: 'damage-reduction', amount: { type: 'constant', value: 20 }, damageSource: {}, target: withWater, duration: whileInPlay,
            })),
            // Your active creature with water energy has a retreat cost of 1 less
            'current-rider': creature('current-rider', 'Current Rider', passive('Current', {
                type: 'retreat-cost-modification', operation: 'decrease', amount: { type: 'constant', value: 1 },
                target: { ...withWater, position: 'active' }, duration: whileInPlay,
            })),
            // Does 50 more damage while it has water energy
            surger: creature('surger', 'Surger', {
                maxHp: 100,
                attacks: [{
                    name: 'Surge',
                    damage: { type: 'conditional', condition: { hasEnergy: { water: 1 }}, trueValue: { type: 'constant', value: 70 }, falseValue: { type: 'constant', value: 20 }},
                    energyRequirements: [{ type: 'water', amount: 1 }],
                }],
            }),
            'surger-evolved': creature('surger-evolved', 'Surger Evolved', {
                maxHp: 150,
                previousStageName: 'Surger',
                attacks: [{
                    name: 'Surge',
                    damage: { type: 'conditional', condition: { hasEnergy: { water: 1 }}, trueValue: { type: 'constant', value: 70 }, falseValue: { type: 'constant', value: 20 }},
                    energyRequirements: [{ type: 'water', amount: 1 }],
                }],
            }),
        },
    });

    const maxHp = (state: ControllerState<Controllers>, playerId: number, fieldIndex: number) => getEffectiveMaxHp(
        repository, state.effects.activePassiveEffects, state.energy.attachedEnergyByInstance, state.field.creatures[playerId][fieldIndex], playerId, fieldIndex,
    );

    it('should apply to a creature with the energy and not one without', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('bloom', 0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'sprout', [ 'well-spring', 'plain' ]),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withEnergy('plain-0-1', { water: 1 }),
                StateBuilder.withTurnNumber(5),
                StateBuilder.withHand(0, [{ templateId: 'bloom' }]),
            ),
        });

        expect(maxHp(state, 0, 2)).to.equal(230, 'A creature with water energy should get the bonus');
        expect(maxHp(state, 0, 1)).to.equal(200, 'A creature without energy should not get the bonus');
    });

    it('should keep applying to a creature with the energy after it evolves', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('bloom', 0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'sprout', [ 'well-spring' ]),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withEnergy('sprout-0', { water: 1 }),
                StateBuilder.withTurnNumber(5),
                StateBuilder.withHand(0, [{ templateId: 'bloom' }]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('bloom', 'Should have evolved');
        expect(maxHp(state, 0, 0)).to.equal(180);
    });

    it('should reduce damage to a creature with the energy', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-hp-creature'),
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
                StateBuilder.withCreatures(1, 'plain', [ 'tide-guard' ]),
                StateBuilder.withEnergy('plain-1', { water: 1 }),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(40);
    });

    it('should not reduce damage to a creature without the energy', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-hp-creature'),
                StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
                StateBuilder.withCreatures(1, 'plain', [ 'tide-guard' ]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(60);
    });

    it('should reduce the retreat cost of an evolved creature with the energy', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('bloom', 0), new RetreatResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'sprout', [ 'current-rider' ]),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withEnergy('sprout-0', { water: 1 }),
                StateBuilder.withTurnNumber(5),
                StateBuilder.withHand(0, [{ templateId: 'bloom' }]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('current-rider', 'Should have retreated for the reduced cost of 1');
        expect(getCurrentTemplateId(state.field.creatures[0][1])).to.equal('bloom');
    });

    it('should match an attack\'s energy condition after the attacker evolves', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('surger-evolved', 0), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'surger'),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withEnergy('surger-0', { water: 1 }),
                StateBuilder.withTurnNumber(5),
                StateBuilder.withHand(0, [{ templateId: 'surger-evolved' }]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(70);
    });
});
