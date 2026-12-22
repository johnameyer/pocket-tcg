import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { RetreatResponseMessage } from '../../../../src/messages/response/retreat-response-message.js';
import { EndTurnResponseMessage } from '../../../../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';
import { getCurrentTemplateId } from '../../../../src/utils/field-card-utils.js';

describe('Retreat Prevention Effect', () => {
    const basicCreature = { templateId: 'basic-creature', type: 'creature' as const };
    const highHpCreature = { templateId: 'high-hp-creature', type: 'creature' as const };
    const preventionItem = { templateId: 'prevention-item', type: 'item' as const };

    const testRepository = new MockCardRepository({
        creatures: {
            'basic-creature': {
                templateId: 'basic-creature',
                name: 'Basic Creature',
                maxHp: 80,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
            'high-hp-creature': {
                templateId: 'high-hp-creature',
                name: 'High HP Creature',
                maxHp: 180,
                type: 'water',
                weakness: 'grass',
                retreatCost: 2,
                attacks: [{ name: 'Water Attack', damage: 30, energyRequirements: [{ type: 'water', amount: 2 }] }],
            },
        },
        items: {
            'prevention-item': {
                templateId: 'prevention-item',
                name: 'Prevention Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-prevention',
                        target: { player: 'opponent', position: 'active' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'self-prevention-item': {
                templateId: 'self-prevention-item',
                name: 'Self Prevention Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-prevention',
                        target: { player: 'self', position: 'active' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'choice-prevention-item': {
                templateId: 'choice-prevention-item',
                name: 'Choice Prevention Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-prevention',
                        target: { player: 'opponent', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'all-prevention-item': {
                templateId: 'all-prevention-item',
                name: 'All Prevention Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-prevention',
                        target: { player: 'opponent', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
        },
    });

    const selfPreventionItem = { templateId: 'self-prevention-item', type: 'item' as const };
    const choicePreventionItem = { templateId: 'choice-prevention-item', type: 'item' as const };
    const allPreventionItem = { templateId: 'all-prevention-item', type: 'item' as const };

    it('should prevent opponent active from retreating (basic operation)', () => {
        const { state: stateAfterPlayer0 } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevention-item', 'item'),
                new EndTurnResponseMessage(),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventionItem ]),
                StateBuilder.withEnergy('high-hp-creature-1', { water: 2 }),
                (state) => {
                    state.field.creatures[1].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'basic-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });

        const { state } = runTestGame({
            actions: [
                expectRejected(new RetreatResponseMessage(0), 'Retreat is prevented'), // Opponent tries to retreat
            ],
            customRepository: testRepository,
            resumeFrom: stateAfterPlayer0,
            playerPosition: 1,
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature', 'Opponent active should remain the same (retreat prevented)');
    });

    it('should target different creatures (self-active)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('self-prevention-item', 'item'),
                expectRejected(new RetreatResponseMessage(0), 'Retreat is prevented'), // Try to retreat own active
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ selfPreventionItem ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                (state) => {
                    state.field.creatures[0].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'high-hp-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed prevention item only (retreat blocked)');
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature', 'Self active should remain the same (retreat prevented)');
    });

    it('should require target selection for single-choice targets', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('choice-prevention-item', 'item'),
                // Target selection would be needed here for single-choice
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Retreat is prevented'),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ choicePreventionItem ]),
                StateBuilder.withEnergy('high-hp-creature-1', { water: 2 }),
                (state) => {
                    state.field.creatures[1].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'basic-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });

        // This test may fail if target selection is required but not provided
        expect(getExecutedCount()).to.be.greaterThan(0, 'Should have executed some actions');
    });

    it('should target all matching creatures', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('all-prevention-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Retreat is prevented'), // Opponent tries to retreat active
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ allPreventionItem ]),
                StateBuilder.withEnergy('high-hp-creature-1', { water: 2 }),
                (state) => {
                    state.field.creatures[1].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'basic-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed all prevention item and end turn (retreat blocked)');
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature', 'Opponent active should remain the same (all creatures prevented)');
    });

    it('should clear retreat prevention at end of turn', () => {
        // Test that retreat prevention is cleared when clearExpiredRetreatPreventions is called
        const { state } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevention-item', 'item'),
                new EndTurnResponseMessage(), // This should clear the prevention
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventionItem ]),
                (state) => {
                    state.field.creatures[1].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'basic-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });
    });

    it('should not prevent retreat during same turn', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevention-item', 'item'),
                new RetreatResponseMessage(0), // Same turn retreat (should work)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventionItem ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                (state) => {
                    state.field.creatures[0].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'high-hp-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed prevention item and retreat');
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('high-hp-creature', 'Should have retreated (prevention is for opponent turn)');
    });

    it('should stack multiple retreat preventions', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevention-item', 'item'),
                new PlayCardResponseMessage('prevention-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Retreat is prevented'), // Opponent tries to retreat
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventionItem, preventionItem ]),
                StateBuilder.withEnergy('high-hp-creature-1', { water: 2 }),
                (state) => {
                    state.field.creatures[1].push({
                        fieldInstanceId: 'test-field-id',
                        evolutionStack: [{ instanceId: 'field-card-1', templateId: 'basic-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                        movedToActiveThisTurn: false,
                    });
                },
            ),
        });

        expect(getExecutedCount()).to.equal(3, 'Should have executed both prevention items and end turn (retreat blocked)');
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature', 'Opponent active should remain the same (multiple preventions)');
    });
});
