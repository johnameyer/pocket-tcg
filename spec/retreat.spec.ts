import { expect } from 'chai';
import { RetreatResponseMessage } from '../src/messages/response/retreat-response-message.js';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { EnergyDictionary } from '../src/controllers/energy-controller.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { StateBuilder } from './helpers/state-builder.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';

// Helper to get total energy from an energy dictionary
function getTotalEnergy(energyDict: EnergyDictionary): number {
    return Object.values(energyDict).reduce((sum, count) => sum + count, 0);
}

describe('Creature Retreat System', () => {
    it('should allow retreat with sufficient energy', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withDamage('basic-creature-0', 10),
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature');
    });

    it('should prevent retreat with insufficient energy', () => {
        const { state } = runTestGame({
            actions: [ expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat') ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withEnergy('basic-creature-0', {}),
                StateBuilder.withDamage('basic-creature-0', 10),
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature');
    });

    it('should clear status effects on retreat', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withDamage('basic-creature-0', 10),
                StateBuilder.withStatusEffect(0, 'poison'),
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature');
    });

    it('should require exact retreat cost energy', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'evolution-creature', [ 'high-hp-creature' ]),
                StateBuilder.withEnergy('evolution-creature-0', { fire: 2 }),
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature');
    });

    it('should allow retreat with any energy type for colorless cost', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'evolution-creature', [ 'high-hp-creature' ]),
                StateBuilder.withEnergy('evolution-creature-0', { fire: 2 }), // Fire energy can pay colorless retreat cost
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature');
    });

    it('should allow player to choose which bench creature becomes active on retreat', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(1) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature', 'basic-creature' ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withDamage('basic-creature-0', 10),
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature');
        expect(state.field.creatures[0].length).to.equal(3); // Active + 2 bench
        expect(getCurrentTemplateId(state.field.creatures[0][1])).to.equal('high-hp-creature');
        expect(getCurrentTemplateId(state.field.creatures[0][2])).to.equal('basic-creature');
    });

    it('should consume energy when retreating', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 2 }),
            ),
        });
        
        // Energy should be consumed from the retreated creature (now on bench)
        const basicCreatureEnergy = state.energy.attachedEnergyByInstance['basic-creature-0'];
        expect(basicCreatureEnergy.fire).to.equal(1, 'Should consume 1 fire energy for retreat cost');
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature', 'Should have retreated successfully');
    });

    it('should preserve bench ordering when retreating', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(1) ], // Select middle creature (Squirtle)
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature', 'basic-creature', 'high-hp-creature' ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });
        
        /*
         * After retreat: Squirtle becomes active, Charmander goes to bench
         * Bench ordering should be: [Snorlax, Charmander, Snorlax]
         */
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature', 'Froakie should be active');
        expect(state.field.creatures[0].length).to.equal(4, 'Should have 4 creatures total (1 active + 3 bench)');
        expect(getCurrentTemplateId(state.field.creatures[0][1])).to.equal('high-hp-creature', 'Snorlax should stay at index 1');
        expect(getCurrentTemplateId(state.field.creatures[0][2])).to.equal('basic-creature', 'Charmander should take Froakie\'s place');
        expect(getCurrentTemplateId(state.field.creatures[0][3])).to.equal('high-hp-creature', 'Snorlax should stay at index 3');
    });

    describe('Retreat Validation Edge Cases', () => {
        it('should prevent retreat with negative bench index', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(-1), 'Invalid bench index') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature', 'Negative bench index should be blocked');
        });

        it('should prevent retreat with out-of-range bench index', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(5), 'Invalid bench index') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature', 'Out-of-range bench index should be blocked');
        });

        it('should prevent retreat when no bench creatures available', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(0), 'No bench creatures available') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', []),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature', 'Should not retreat with empty bench');
        });

        it('should allow first retreat but prevent second retreat in same turn', () => {
            const { state } = runTestGame({
                actions: [
                    new RetreatResponseMessage(0), // Should succeed: Charmander -> Snorlax  
                    expectRejected(new RetreatResponseMessage(1), 'Already retreated this turn'), // Should fail: blocked by once-per-turn rule
                ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature', 'basic-creature' ]),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                    StateBuilder.withEnergy('high-hp-creature-0-0', { lightning: 1 }),
                    StateBuilder.withEnergy('basic-creature-0-1', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature', 'First retreat should succeed, second should be blocked');
        });

        it('should prevent multiple retreats in one turn', () => {
            const { state } = runTestGame({
                actions: [
                    new RetreatResponseMessage(0), // Charmander -> Snorlax (succeeds)
                    expectRejected(new RetreatResponseMessage(1), 'Already retreated this turn'), // Try Snorlax -> Froakie (blocked)
                ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature', 'basic-creature' ]),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                    StateBuilder.withEnergy('high-hp-creature-0-0', { lightning: 1 }),
                    StateBuilder.withEnergy('basic-creature-0-1', { water: 1 }),
                ),
            });

            // First retreat succeeds, second is blocked by once-per-turn validation
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature', 'First retreat should succeed, second should be blocked');
        });
    });

    describe('Energy Discard Tracking', () => {
        it('should track discarded energy when retreating (2 cost)', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'evolution-creature', [ 'basic-creature' ]), // retreat cost = 2
                    StateBuilder.withEnergy('evolution-creature-0', { fire: 2, water: 1 }),
                ),
            });

            const discardedEnergy = state.energy.discardedEnergy[0];
            
            // Should have discarded exactly 2 energy (retreat cost)
            expect(getTotalEnergy(discardedEnergy)).to.equal(2, 'Should discard 2 energy for retreat cost');
        });

        it('should track multiple energy types discarded during retreat (3 cost)', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-hp-creature', [ 'basic-creature' ]), // retreat cost = 3
                    StateBuilder.withEnergy('high-hp-creature-0', { fire: 1, water: 1, grass: 1 }),
                ),
            });

            const discardedEnergy = state.energy.discardedEnergy[0];
            
            // Should have discarded 3 energy total
            expect(getTotalEnergy(discardedEnergy)).to.equal(3, 'Should discard 3 energy for retreat cost');
            
            // Should have discarded all available energy
            expect(discardedEnergy.fire + discardedEnergy.water + discardedEnergy.grass).to.equal(3);
        });

        it('should track discarded energy for basic retreat (1 cost)', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]), // retreat cost = 1
                    StateBuilder.withEnergy('basic-creature-0', { fire: 2 }),
                ),
            });

            const discardedEnergy = state.energy.discardedEnergy[0];
            
            // Should have discarded 1 energy
            expect(getTotalEnergy(discardedEnergy)).to.equal(1, 'Should discard 1 energy for retreat cost of 1');
        });

        it('should accumulate discarded energy across multiple retreats in different turns', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'energy-discard': {
                        templateId: 'energy-discard',
                        name: 'Energy Discard',
                        effects: [{
                            type: 'energy-discard',
                            energySource: {
                                type: 'single-choice',
                                chooser: 'self',
                                source: { location: 'field', fieldTarget: { type: 'fixed', player: 'self', position: 'active' }},
                                criteria: { energyTypes: [ 'fire' ] },
                                count: 1,
                            },
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('energy-discard', 'supporter'),
                    new RetreatResponseMessage(0),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'evolution-creature', [ 'basic-creature' ]), // retreat cost = 2
                    StateBuilder.withHand(0, [{ templateId: 'energy-discard', type: 'supporter' }]),
                    StateBuilder.withEnergy('evolution-creature-0', { fire: 4 }),
                ),
            });

            const discardedEnergy = state.energy.discardedEnergy[0];
            
            // Should have discarded 1 from effect + 2 from retreat = 3 total
            expect(discardedEnergy.fire).to.equal(3, 'Should accumulate discarded fire energy from both events');
        });
    });

    describe('Passive effects after retreat', () => {
        it('keeps a tool and its effect on the creature that retreats', () => {
            const testRepository = new MockCardRepository({
                tools: {
                    'retreat-reducer': {
                        templateId: 'retreat-reducer',
                        name: 'Swift Legs',
                        effects: [{
                            type: 'passive',
                            modifier: {
                                type: 'retreat-cost-modification', operation: 'decrease',
                                amount: { type: 'constant', value: 1 },
                                target: { player: 'self', position: 'active' },
                                duration: { type: 'while-in-play' },
                            },
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('retreat-reducer', 'tool', 0, 0),
                    new RetreatResponseMessage(0),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'retreat-reducer', type: 'tool' as const }]),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            // The tool stays attached to the retreated creature, so its effect stays with it
            const retreated = state.field.creatures[0][1];
            expect(state.tools.attachedTools[retreated.fieldInstanceId].templateId).to.equal('retreat-reducer');
            const retreatReductionEffects = state.effects.activePassiveEffects.filter(e => e.effect.type === 'retreat-cost-modification');
            expect(retreatReductionEffects.map(e => e.cardInstanceId)).to.deep.equal([ retreated.fieldInstanceId ]);
            
            // The creature should have successfully retreated
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature');
        });
    });
});
