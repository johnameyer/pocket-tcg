import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { RetreatResponseMessage } from '../../../../src/messages/response/retreat-response-message.js';
import { EndTurnResponseMessage } from '../../../../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';
import { getCurrentTemplateId } from '../../../../src/utils/field-card-utils.js';

describe('Retreat Cost Modification Effect', () => {
    const lowCostCreature = { templateId: 'low-cost-creature', type: 'creature' as const };
    const highCostCreature = { templateId: 'high-cost-creature', type: 'creature' as const };
    const increaseItem = { templateId: 'increase-item', type: 'item' as const };

    const testRepository = new MockCardRepository({
        creatures: {
            'low-cost-creature': {
                templateId: 'low-cost-creature',
                name: 'Low Cost Creature',
                maxHp: 80,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
            'high-cost-creature': {
                templateId: 'high-cost-creature',
                name: 'High Cost Creature',
                maxHp: 180,
                type: 'water',
                weakness: 'grass',
                retreatCost: 3,
                attacks: [{ name: 'Water Attack', damage: 30, energyRequirements: [{ type: 'water', amount: 2 }] }],
            },
            'zero-cost-creature': {
                templateId: 'zero-cost-creature',
                name: 'Zero Cost Creature',
                maxHp: 60,
                type: 'psychic',
                weakness: 'darkness',
                retreatCost: 0,
                attacks: [{ name: 'Psychic Attack', damage: 15, energyRequirements: [{ type: 'psychic', amount: 1 }] }],
            },
            'floating-creature': {
                templateId: 'floating-creature',
                name: 'Floating Creature',
                maxHp: 100,
                type: 'psychic',
                weakness: 'darkness',
                retreatCost: 3,
                attacks: [{ name: 'Psychic Attack', damage: 15, energyRequirements: [{ type: 'psychic', amount: 1 }] }],
                ability: {
                    name: 'Float',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'retreat-cost-modification', operation: 'set',
                            amount: { type: 'constant', value: 0 },
                            target: { isSource: true },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            },
            'charged-floater': {
                templateId: 'charged-floater',
                name: 'Charged Floater',
                maxHp: 100,
                type: 'psychic',
                weakness: 'darkness',
                retreatCost: 3,
                attacks: [{ name: 'Psychic Attack', damage: 15, energyRequirements: [{ type: 'psychic', amount: 1 }] }],
                ability: {
                    name: 'Charged Float',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'retreat-cost-modification', operation: 'set',
                            amount: { type: 'constant', value: 0 },
                            // While it has any energy attached
                            condition: { type: 'count', countType: 'energy', fieldCriteria: { isSource: true }},
                            target: { isSource: true },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            },
            'pinned-creature': {
                templateId: 'pinned-creature',
                name: 'Pinned Creature',
                maxHp: 100,
                type: 'psychic',
                weakness: 'darkness',
                retreatCost: 1,
                attacks: [{ name: 'Psychic Attack', damage: 15, energyRequirements: [{ type: 'psychic', amount: 1 }] }],
                ability: {
                    name: 'Pinned',
                    trigger: { type: 'passive' },
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'retreat-cost-modification', operation: 'set',
                            amount: { type: 'constant', value: 2 },
                            target: { isSource: true },
                            duration: { type: 'while-in-play' },
                        },
                    }],
                },
            },
        },
        items: {
            'increase-item': {
                templateId: 'increase-item',
                name: 'Increase Retreat Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'increase',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'opponent', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'increase-by-two': {
                templateId: 'increase-by-two',
                name: 'Increase Retreat By Two',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'increase',
                        amount: { type: 'constant', value: 2 },
                        target: { player: 'opponent', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'increase-active': {
                templateId: 'increase-active',
                name: 'Increase Active Retreat',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'increase',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'opponent', location: 'field', position: 'active' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'increase-bench': {
                templateId: 'increase-bench',
                name: 'Increase Bench Retreat',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'increase',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'opponent', location: 'field', position: 'bench' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'increase-self': {
                templateId: 'increase-self',
                name: 'Increase Self Retreat',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'increase',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'self', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'reduce-item': {
                templateId: 'reduce-item',
                name: 'Reduce Retreat Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'decrease',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'self', location: 'field' },
                        duration: { type: 'until-end-of-turn' },
                    },
                }],
            },
            'reduce-active': {
                templateId: 'reduce-active',
                name: 'Reduce Active Retreat',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'retreat-cost-modification', operation: 'decrease',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'self', location: 'field', position: 'active' },
                        duration: { type: 'until-end-of-turn' },
                    },
                }],
            },
        },
    });

    const zeroCostCreature = { templateId: 'zero-cost-creature', type: 'creature' as const };
    const increaseByTwo = { templateId: 'increase-by-two', type: 'item' as const };
    const increaseActive = { templateId: 'increase-active', type: 'item' as const };
    const increaseBench = { templateId: 'increase-bench', type: 'item' as const };
    const increaseSelf = { templateId: 'increase-self', type: 'item' as const };
    const reduceItem = { templateId: 'reduce-item', type: 'item' as const };
    const reduceActive = { templateId: 'reduce-active', type: 'item' as const };

    it('should increase retreat cost by 1 (basic operation)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Opponent tries to retreat (needs 2 energy now instead of 1)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]), // Add bench
                StateBuilder.withHand(0, [ increaseItem ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 1 }), // Only 1 energy, needs 2
            ),
        });

        // Verify creature didn't retreat
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('low-cost-creature', 'Should not have retreated (cost increased)');
    });


    it('should allow retreat with sufficient energy after increase', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(),
                new RetreatResponseMessage(0), // Opponent retreats with enough energy
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]), // Add bench
                StateBuilder.withHand(0, [ increaseItem ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 2 }), // Has 2 energy to retreat
            ),
        });

        // Verify creature retreated successfully
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-cost-creature', 'Should have retreated (had enough energy)');
    });

    it('should increase retreat cost by 2', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-by-two', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Opponent tries to retreat (needs 3 energy now instead of 1)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]), // Retreat cost 1, becomes 3
                StateBuilder.withHand(0, [ increaseByTwo ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 2 }), // Only 2 energy, needs 3
            ),
        });

        // Verify creature didn't retreat
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('low-cost-creature', 'Should not have retreated (cost increased by 2)');
    });

    it('should increase zero retreat cost to one', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Opponent tries to retreat (needs 1 energy now instead of 0)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'zero-cost-creature', [ 'high-cost-creature' ]), // Add bench creature
                StateBuilder.withHand(0, [ increaseItem ]),
                // No energy attached
            ),
        });

        // Verify creature didn't retreat
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('zero-cost-creature', 'Should not have retreated (cost increased from 0 to 1)');
    });

    it('should increase only active creature when targeted', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-active', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Opponent tries to retreat active
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]), // Active with retreat cost 1, becomes 2
                StateBuilder.withHand(0, [ increaseActive ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 1 }), // Only 1 energy
            ),
        });

        // Verify active didn't retreat
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('low-cost-creature', 'Active should not have retreated');
    });

    it('should increase only bench creatures when targeted', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-bench', 'item'),
                new EndTurnResponseMessage(),
                new RetreatResponseMessage(0), // Opponent retreats active (not affected by bench increase)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]), // Active cost 1, bench cost 2
                StateBuilder.withHand(0, [ increaseBench ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 1 }), // Enough for active (cost 1)
            ),
        });

        // Active retreated because bench targeting doesn't affect active retreat cost
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-cost-creature');
    });

    it('should increase self retreat cost when targeted', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-self', 'item'),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Try to retreat own active (cost increased same turn)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature', [ 'high-cost-creature' ]), // Cost 1, increased to 2
                StateBuilder.withCreatures(1, 'low-cost-creature'),
                StateBuilder.withHand(0, [ increaseSelf ]),
                StateBuilder.withEnergy('low-cost-creature-0', { fire: 1 }), // Only 1 energy, need 2
            ),
        });

        // Own creature didn't retreat because cost increased same-turn (need 2 energy, have 1)
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature');
    });

    it('should increase own retreat cost immediately (same turn)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-self', 'item'),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Same turn retreat after increase-self
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature', [ 'high-cost-creature' ]),
                StateBuilder.withCreatures(1, 'low-cost-creature'),
                StateBuilder.withHand(0, [ increaseSelf ]),
                StateBuilder.withEnergy('low-cost-creature-0', { fire: 1 }), // Only 1 energy, need 2 after increase
            ),
        });

        // Retreat blocked: increase-self targets self's active (cost 1 → 2), effect applies same-turn
        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Retreat blocked by same-turn increase');
    });

    it('should expire at correct time based on duration', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                // Turn 2: P0 plays increase-item (duration: until-end-of-next-turn, valid through turn 3)
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(), // P0 ends, turn becomes 3
                
                // Turn 3: P1's turn, effect still active, retreat cost increased
                new EndTurnResponseMessage(), // P1 ends, turn becomes 4, effect expires
                
                // Turn 4: P0's turn
                new EndTurnResponseMessage(), // P0 ends, turn becomes 5
                
                // Turn 5: P1's turn, effect expired, can retreat with 1 energy
                new RetreatResponseMessage(0),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]),
                StateBuilder.withHand(0, [ increaseItem ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 1 }), // 1 energy (enough after expiration)
            ),
        });

        // Verify retreat worked after increase expired
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-cost-creature', 'Should have retreated after increase expired');
    });

    it('should stack multiple retreat cost increases', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-item', 'item'),
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Opponent tries to retreat (needs 3 energy now)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'low-cost-creature', [ 'high-cost-creature' ]), // Retreat cost 1, becomes 3 (1 + 1 + 1)
                StateBuilder.withHand(0, [ increaseItem, increaseItem ]),
                StateBuilder.withEnergy('low-cost-creature-1', { fire: 2 }), // Only 2 energy, needs 3
            ),
        });

        // Verify creature didn't retreat
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('low-cost-creature', 'Should not have retreated (cost increased by stacked effects)');
    });

    it('should increase already high retreat costs', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'), // Opponent tries to retreat (needs 4 energy now)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-cost-creature'),
                StateBuilder.withCreatures(1, 'high-cost-creature', [ 'low-cost-creature' ]), // Retreat cost 3, becomes 4
                StateBuilder.withHand(0, [ increaseItem ]),
                StateBuilder.withEnergy('high-cost-creature-1', { water: 3 }), // Only 3 energy, needs 4
            ),
        });

        // Verify creature didn't retreat
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-cost-creature', 'Should not have retreated (high cost increased further)');
    });

    describe('Retreat Cost Reduction', () => {
        it('should reduce retreat cost by 1 (basic operation)', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('reduce-item', 'item'),
                    new RetreatResponseMessage(0), // Retreat with cost reduction
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-cost-creature', [ 'low-cost-creature' ]),
                    StateBuilder.withEnergy('high-cost-creature-0', { water: 2 }), // Normal cost 3, reduced to 2
                    StateBuilder.withHand(0, [ reduceItem ]),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Should have played item and retreated');
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Low cost creature should be active after retreat');
        });

        it('should reduce active creature cost when targeted', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('reduce-active', 'item'),
                    new RetreatResponseMessage(0), // Retreat with cost reduction
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-cost-creature', [ 'low-cost-creature' ]),
                    StateBuilder.withEnergy('high-cost-creature-0', { water: 2 }), // Cost reduced to 2
                    StateBuilder.withHand(0, [ reduceActive ]),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Should have played item and retreated');
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Should have retreated with targeted reduction');
        });
    });

    describe('Conditional on a stadium in play', () => {
        const stadiumRepository = new MockCardRepository({
            creatures: {
                'stadium-free-retreat': {
                    templateId: 'stadium-free-retreat',
                    name: 'Stadium Free Retreat',
                    maxHp: 100,
                    type: 'lightning',
                    retreatCost: 2,
                    attacks: [{ name: 'Spark', damage: 20, energyRequirements: [{ type: 'lightning', amount: 1 }] }],
                    ability: {
                        name: 'Stadium Surfer',
                        trigger: { type: 'passive' },
                        effects: [{
                            type: 'passive',
                            modifier: {
                                type: 'retreat-cost-modification', operation: 'decrease',
                                // Its whole retreat cost, only while a stadium is in play
                                amount: { type: 'multiplication', base: { type: 'stadium-in-play' }, multiplier: { type: 'constant', value: 2 }},
                                target: { player: 'self', position: 'active' },
                                duration: { type: 'while-in-play' },
                            },
                        }],
                    },
                },
            },
        });

        const retreat = (action: Parameters<typeof runTestGame>[0]['actions'][number], ...customizers: Parameters<typeof StateBuilder.combine>) => runTestGame({
            actions: [ action ],
            customRepository: stadiumRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'stadium-free-retreat', [ 'basic-creature' ]),
                ...customizers,
            ),
        });

        it('should have no retreat cost while a stadium is in play', () => {
            const { state, getExecutedCount } = retreat(new RetreatResponseMessage(0), StateBuilder.withStadium('basic-stadium', 1));

            expect(getExecutedCount()).to.equal(1, 'Should have retreated without energy');
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature');
        });

        it('should keep its retreat cost without a stadium', () => {
            const { state } = retreat(expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'));

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('stadium-free-retreat', 'Should not retreat without energy');
        });
    });

    describe('Set Operation', () => {
        it('should retreat for free with no retreat cost', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'floating-creature', [ 'low-cost-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Should have retreated without energy');
        });

        it('should keep no retreat cost under an opponent\'s increase', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('increase-item', 'item'),
                    new EndTurnResponseMessage(),
                    new RetreatResponseMessage(0),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'low-cost-creature'),
                    StateBuilder.withCreatures(1, 'floating-creature', [ 'high-cost-creature' ]),
                    StateBuilder.withHand(0, [ increaseItem ]),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-cost-creature', 'Should have retreated without energy despite the +1');
        });

        it('should not set the retreat cost of other creatures', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'low-cost-creature', [ 'floating-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Should not have retreated without energy');
        });

        it('should set the retreat cost after decreases', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('reduce-item', 'item'),
                    expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat'),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'pinned-creature', [ 'low-cost-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                    StateBuilder.withEnergy('pinned-creature-0', { psychic: 1 }),
                    StateBuilder.withHand(0, [ reduceItem ]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should only have played the item');
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('pinned-creature', 'Should not have retreated for less than the set cost of 2');
        });

        it('should set the retreat cost while its condition is met', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'charged-floater', [ 'low-cost-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                    StateBuilder.withEnergy('charged-floater-0', { psychic: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Should have retreated');
            expect(state.energy.attachedEnergyByInstance['charged-floater-0'].psychic).to.equal(1, 'Should not have paid any energy');
        });

        it('should not set the retreat cost while its condition is not met', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'charged-floater', [ 'low-cost-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('charged-floater', 'Should not have retreated for its cost of 3');
        });
    });

    describe('Dynamic Amounts', () => {
        // Retreat cost is 2 less while any creature on the Bench has Energy attached
        const benchEnergyRepository = new MockCardRepository({
            creatures: {
                'low-cost-creature': testRepository.getCreature('low-cost-creature'),
                'bench-powered-creature': {
                    ...testRepository.getCreature('high-cost-creature'),
                    templateId: 'bench-powered-creature',
                    name: 'Bench Powered Creature',
                    ability: {
                        name: 'Bench Power',
                        trigger: { type: 'passive' },
                        effects: [{
                            type: 'passive',
                            modifier: {
                                type: 'retreat-cost-modification', operation: 'decrease',
                                amount: {
                                    type: 'comparison',
                                    left: { type: 'count', countType: 'energy', fieldCriteria: { player: 'self', position: 'bench' }},
                                    operator: '>',
                                    right: { type: 'constant', value: 0 },
                                    trueValue: { type: 'constant', value: 2 },
                                    falseValue: { type: 'constant', value: 0 },
                                },
                                target: { player: 'self', position: 'active' },
                                duration: { type: 'while-in-play' },
                            },
                        }],
                    },
                },
            },
        });

        it('should not count creatures outside the position the amount names', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new RetreatResponseMessage(0), 'Insufficient energy to retreat') ],
                customRepository: benchEnergyRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'bench-powered-creature', [ 'low-cost-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                    // Energy only on the Active: the cost of 3 is not reduced
                    StateBuilder.withEnergy('bench-powered-creature-0', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('bench-powered-creature', 'Should not have retreated without energy on the Bench');
        });

        it('should apply the amount when creatures in the named position match', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: benchEnergyRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'bench-powered-creature', [ 'low-cost-creature' ]),
                    StateBuilder.withCreatures(1, 'low-cost-creature'),
                    StateBuilder.withEnergy('bench-powered-creature-0', { water: 1 }),
                    StateBuilder.withEnergy('low-cost-creature-0-0', { fire: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('low-cost-creature', 'Should have retreated for the reduced cost of 1');
        });
    });
});
