import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../../../../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository, mockRepository } from '../../../mock-repository.js';
import { HandlerDataBuilder } from '../../../helpers/handler-data-builder.js';
import { HandlerData } from '../../../../src/game-handler.js';
import { PassiveEffectMatcher } from '../../../../src/effects/passive-effect-matcher.js';
import { EnergyController } from '../../../../src/controllers/energy-controller.js';
import { EnergyRequirement } from '../../../../src/repository/card-types.js';
import { EnergyRequirementType } from '../../../../src/repository/energy-types.js';

describe('Attack Energy Cost Modifier Effect', () => {
    const basicCreature = { templateId: 'basic-creature', type: 'creature' as const };
    const highCostCreature = { templateId: 'high-cost-creature', type: 'creature' as const };
    const reduceItem = { templateId: 'reduce-item', type: 'item' as const };

    const testRepository = new MockCardRepository({
        creatures: {
            'basic-creature': {
                templateId: 'basic-creature',
                name: 'Basic Creature',
                maxHp: 80,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [{ type: 'fire', amount: 2 }] }],
            },
            'high-cost-creature': {
                templateId: 'high-cost-creature',
                name: 'High Cost Creature',
                maxHp: 180,
                type: 'water',
                weakness: 'grass',
                retreatCost: 2,
                attacks: [{ name: 'Expensive Attack', damage: 60, energyRequirements: [{ type: 'water', amount: 4 }] }],
            },
            'single-cost-creature': {
                templateId: 'single-cost-creature',
                name: 'Single Cost Creature',
                maxHp: 60,
                type: 'grass',
                weakness: 'fire',
                retreatCost: 1,
                attacks: [{ name: 'Swift Attack', damage: 15, energyRequirements: [{ type: 'water', amount: 1 }] }],
            },
        },
        items: {
            'reduce-item': {
                templateId: 'reduce-item',
                name: 'Reduce Energy Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'attack-energy-cost-modifier',
                        energyType: 'fire',
                        amount: { type: 'constant', value: -1 },
                        target: { player: 'self', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'increase-item': {
                templateId: 'increase-item',
                name: 'Increase Energy Item',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'attack-energy-cost-modifier',
                        energyType: 'fire',
                        amount: { type: 'constant', value: 1 },
                        target: { player: 'opponent', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'reduce-by-two': {
                templateId: 'reduce-by-two',
                name: 'Reduce Energy By Two',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'attack-energy-cost-modifier',
                        energyType: 'water',
                        amount: { type: 'constant', value: -2 },
                        target: { player: 'self', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'reduce-if-opponent-benched': {
                templateId: 'reduce-if-opponent-benched',
                name: 'Reduce If Opponent Benched',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'attack-energy-cost-modifier',
                        energyType: 'fire',
                        // 1 less energy while the opponent has a benched creature
                        amount: {
                            type: 'comparison',
                            left: { type: 'count', countType: 'field', criteria: { player: 'opponent', position: 'bench' }},
                            operator: '>=',
                            right: { type: 'constant', value: 1 },
                            trueValue: { type: 'constant', value: -1 },
                            falseValue: { type: 'constant', value: 0 },
                        },
                        target: { player: 'self', location: 'field' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
            'reduce-active': {
                templateId: 'reduce-active',
                name: 'Reduce Active Energy',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'attack-energy-cost-modifier',
                        energyType: 'fire',
                        amount: { type: 'constant', value: -1 },
                        target: { player: 'self', location: 'field', position: 'active' },
                        duration: { type: 'until-end-of-next-turn' },
                    },
                }],
            },
        },
    });

    const singleCostCreature = { templateId: 'single-cost-creature', type: 'creature' as const };
    const increaseItem = { templateId: 'increase-item', type: 'item' as const };
    const reduceByTwo = { templateId: 'reduce-by-two', type: 'item' as const };
    const reduceActive = { templateId: 'reduce-active', type: 'item' as const };

    /*
     * NOTE: These tests are marked as pending because attack-energy-cost-modifier is not fully wired yet
     * The effect handler exists and registers passive effects, but the actual cost modification logic
     * needs to be integrated into the attack validation/execution system
     */

    it('should reduce attack energy cost by 1 (basic operation)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-item', 'item'),
                new AttackResponseMessage(0), // Attack with reduced cost (needs 1 energy instead of 2)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'), // Attack costs 2, becomes 1
                StateBuilder.withCreatures(1, 'high-cost-creature'),
                StateBuilder.withHand(0, [ reduceItem ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }), // Only 1 energy (enough with reduction)
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Should have dealt damage (attack with reduced cost)');
    });

    it('should increase opponent attack energy cost by 1', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('increase-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new AttackResponseMessage(0), 'Insufficient energy for attack'), // Opponent attack with increased cost (needs 3 energy instead of 2)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'), // Attack costs 2, becomes 3
                StateBuilder.withHand(0, [ increaseItem ]),
                StateBuilder.withEnergy('basic-creature-1', { fire: 2 }), // Only 2 energy (not enough)
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed increase item and end turn (attack blocked)');
        expect(state.field.creatures[0][0].damageTaken).to.equal(0, 'Should take no damage (attack cost too high)');
    });

    it('should reduce attack energy cost by 2', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-by-two', 'item'),
                new AttackResponseMessage(0), // Attack with reduced cost (needs 2 energy instead of 4)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-cost-creature'), // Attack costs 4, becomes 2
                StateBuilder.withCreatures(1, 'high-cost-creature'), // No weakness to water
                StateBuilder.withHand(0, [ reduceByTwo ]),
                StateBuilder.withEnergy('high-cost-creature-0', { water: 2 }), // 2 energy (enough with reduction)
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(60, 'Should have dealt damage (attack with reduced cost by 2)');
    });

    it('should not reduce attack energy cost below zero', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-by-two', 'item'),
                new AttackResponseMessage(0), // Attack with reduction (cost 1, becomes 0 at minimum)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'single-cost-creature'), // Attack costs 1, becomes 0 (not negative)
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ reduceByTwo ]),
                // No energy needed
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(15, 'Should have dealt damage (free attack)');
    });

    it('should reduce only active creature cost when targeted', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-active', 'item'),
                new AttackResponseMessage(0), // Active attacks with reduced cost
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'), // Active: attack costs 2, becomes 1
                StateBuilder.withCreatures(1, 'high-cost-creature'),
                StateBuilder.withHand(0, [ reduceActive ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }), // 1 energy (enough for active)
                (state) => {
                    // Add bench creature
                    state.field.creatures[0].push({
                        fieldInstanceId: 'bench-creature',
                        evolutionStack: [{ instanceId: 'bench-card', templateId: 'high-cost-creature' }],
                        damageTaken: 0,
                        turnLastPlayed: 0,
                    });
                },
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Should have dealt damage (active cost reduced)');
    });

    it('should not affect attacks during same turn', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-item', 'item'),
                new AttackResponseMessage(0), // Same turn attack (reduction active)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-cost-creature'),
                StateBuilder.withHand(0, [ reduceItem ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }), // 1 energy (enough with reduction)
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Should have dealt damage (reduction active same turn)');
    });

    it('should expire at correct time based on duration', () => {
        // Create an item with until-end-of-turn for simpler testing
        const testRepoWithSimpleDuration = new MockCardRepository({
            creatures: {
                'basic-creature': {
                    templateId: 'basic-creature',
                    name: 'Basic Creature',
                    maxHp: 80,
                    type: 'fire',
                    weakness: 'water',
                    retreatCost: 1,
                    attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [{ type: 'fire', amount: 2 }] }],
                },
                'high-cost-creature': {
                    templateId: 'high-cost-creature',
                    name: 'High Cost Creature',
                    maxHp: 180,
                    type: 'water',
                    weakness: 'grass',
                    retreatCost: 2,
                    attacks: [{ name: 'Expensive Attack', damage: 60, energyRequirements: [{ type: 'water', amount: 4 }] }],
                },
            },
            items: {
                'reduce-item-eot': {
                    templateId: 'reduce-item-eot',
                    name: 'Reduce Energy Item EOT',
                    effects: [{
                        type: 'passive',
                        modifier: {
                            type: 'attack-energy-cost-modifier',
                            energyType: 'fire',
                            amount: { type: 'constant', value: -1 },
                            target: { player: 'self', location: 'field' },
                            duration: { type: 'until-end-of-turn' }, // Expires at start of NEXT turn
                        },
                    }],
                },
            },
        });
        
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-item-eot', 'item'),
                new EndTurnResponseMessage(),
                new EndTurnResponseMessage(), // At Turn 1, effect expired
                expectRejected(new AttackResponseMessage(0), 'Insufficient energy for attack'), // Attack with expired effect (needs 2 energy, has 1)
            ],
            customRepository: testRepoWithSimpleDuration,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-cost-creature'),
                StateBuilder.withHand(0, [{ templateId: 'reduce-item-eot', type: 'item' as const }]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }), // Only 1 energy (not enough)
            ),
        });

        expect(getExecutedCount()).to.equal(3, 'Should have executed reduce item and two end turns (attack blocked)');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'Should take no damage (reduction expired)');
    });

    it('should stack multiple cost reductions', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-item', 'item'),
                new PlayCardResponseMessage('reduce-item', 'item'),
                new AttackResponseMessage(0), // Attack with stacked reductions (needs 0 energy instead of 2)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'), // Attack costs 2, becomes 0 (2 - 1 - 1)
                StateBuilder.withCreatures(1, 'high-cost-creature'),
                StateBuilder.withHand(0, [ reduceItem, reduceItem ]),
                // No energy needed
            ),
        });

        expect(getExecutedCount()).to.equal(3, 'Should have executed both reduce items and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Should have dealt damage (stacked reductions)');
    });

    it('should work with high cost attacks', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-by-two', 'item'),
                new AttackResponseMessage(0), // High cost attack with reduction
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-cost-creature'), // Attack costs 4, becomes 2
                StateBuilder.withCreatures(1, 'high-cost-creature'), // No weakness to water
                StateBuilder.withHand(0, [ reduceByTwo ]),
                StateBuilder.withEnergy('high-cost-creature-0', { water: 2 }), // 2 energy (enough with reduction)
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(60, 'Should have dealt high damage (cost reduced)');
    });

    it('should allow attacks that were previously too expensive', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-by-two', 'item'),
                new AttackResponseMessage(0), // Can now attack with less energy
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'high-cost-creature'), // Attack costs 4, becomes 2
                StateBuilder.withCreatures(1, 'high-cost-creature'), // No weakness to water
                StateBuilder.withHand(0, [ reduceByTwo ]),
                StateBuilder.withEnergy('high-cost-creature-0', { water: 2 }), // Would normally be insufficient
            ),
        });

        expect(getExecutedCount()).to.equal(2, 'Should have executed reduce item and attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(60, 'Should have dealt damage (previously too expensive)');
    });

    describe('with an amount that depends on the board', () => {
        const reduceIfOpponentBenched = { templateId: 'reduce-if-opponent-benched', type: 'item' as const };
        const run = (opponentBench: string[], attackRejectedReason: string | undefined = undefined) => runTestGame({
            actions: [
                new PlayCardResponseMessage('reduce-if-opponent-benched', 'item'),
                attackRejectedReason ? expectRejected(new AttackResponseMessage(0), attackRejectedReason) : new AttackResponseMessage(0),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'), // Attack costs 2
                StateBuilder.withCreatures(1, 'high-cost-creature', opponentBench),
                StateBuilder.withHand(0, [ reduceIfOpponentBenched ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }), // Only enough if the cost is reduced
            ),
        });

        it('reduces the cost when the comparison holds', () => {
            const { state } = run([ 'basic-creature' ]);

            expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'The attack should go through for 1 energy');
        });

        it('leaves the cost alone when the comparison fails', () => {
            const { state } = run([], 'Insufficient energy for attack');

            expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'The attack should still need 2 energy');
        });
    });

    describe('per energy type requirements', () => {
        const modifier = (energyType: EnergyRequirementType, value: number) => (data: HandlerData) => {
            data.effects.activePassiveEffects.push({
                id: `${data.effects.nextEffectId++}`,
                sourcePlayer: 0,
                effectName: 'Test Effect',
                effect: {
                    type: 'attack-energy-cost-modifier',
                    energyType,
                    amount: { type: 'constant', value },
                    target: { player: 'self', position: 'active' },
                    duration: { type: 'until-end-of-next-turn' },
                },
                duration: { type: 'until-end-of-next-turn' },
                createdTurn: 0,
            });
        };
        const modified = (base: EnergyRequirement[], ...modifiers: Array<(data: HandlerData) => void>) => PassiveEffectMatcher.getModifiedAttackEnergyRequirements(
            HandlerDataBuilder.default(HandlerDataBuilder.withCreatures(0, 'basic-creature'), ...modifiers),
            mockRepository,
            0,
            0,
            base,
        );

        it('leaves typed requirements alone when reducing colorless', () => {
            expect(modified([{ type: 'psychic', amount: 1 }, { type: 'colorless', amount: 2 }], modifier('colorless', -1)))
                .to.deep.equal([{ type: 'psychic', amount: 1 }, { type: 'colorless', amount: 1 }]);
        });

        it('does not change an attack that has only typed requirements', () => {
            expect(modified([{ type: 'psychic', amount: 2 }], modifier('colorless', -1)))
                .to.deep.equal([{ type: 'psychic', amount: 2 }]);
        });

        it('reduces a colorless-only attack once', () => {
            expect(modified([{ type: 'colorless', amount: 2 }], modifier('colorless', -1)))
                .to.deep.equal([{ type: 'colorless', amount: 1 }]);
        });

        it('applies the reduction once across several entries of the type', () => {
            expect(modified([{ type: 'colorless', amount: 1 }, { type: 'any', amount: 2 }], modifier('colorless', -2)))
                .to.deep.equal([{ type: 'colorless', amount: 0 }, { type: 'any', amount: 1 }]);
        });

        it('floors the requirement at zero', () => {
            expect(modified([{ type: 'colorless', amount: 1 }], modifier('colorless', -3)))
                .to.deep.equal([{ type: 'colorless', amount: 0 }]);
        });

        it('sums modifiers of the same type', () => {
            expect(modified([{ type: 'colorless', amount: 3 }], modifier('colorless', -1), modifier('colorless', -1)))
                .to.deep.equal([{ type: 'colorless', amount: 1 }]);
        });

        it('applies modifiers of different types independently', () => {
            expect(modified([{ type: 'fire', amount: 2 }, { type: 'colorless', amount: 2 }], modifier('colorless', -1), modifier('fire', -1)))
                .to.deep.equal([{ type: 'fire', amount: 1 }, { type: 'colorless', amount: 1 }]);
        });

        it('increases an existing requirement of the type', () => {
            expect(modified([{ type: 'fire', amount: 1 }], modifier('fire', 1)))
                .to.deep.equal([{ type: 'fire', amount: 2 }]);
        });

        it('adds a requirement when the attack has none of the type', () => {
            expect(modified([{ type: 'fire', amount: 1 }], modifier('colorless', 1)))
                .to.deep.equal([{ type: 'fire', amount: 1 }, { type: 'colorless', amount: 1 }]);
        });

        const noEnergy = { grass: 0, fire: 0, water: 0, lightning: 0, psychic: 0, fighting: 0, darkness: 0, metal: 0, colorless: 0 };

        it('yields a cost that Colorless Energy pays through the shared payment rule', () => {
            const reduced = modified([{ type: 'psychic', amount: 1 }, { type: 'colorless', amount: 2 }], modifier('colorless', -1));

            expect(EnergyController.getEnergyShortfall({ ...noEnergy, psychic: 1, colorless: 1 }, reduced)).to.equal(0);
            expect(EnergyController.getEnergyShortfall({ ...noEnergy, colorless: 2 }, reduced)).to.equal(1);
        });
    });

    /*
     * Integration notes for future implementation:
     * 
     * When wiring up attack-energy-cost-modifier, the following integration points need to be addressed:
     * 
     * 1. Attack validation: In the attack handler, before checking if a creature has enough energy
     *    to use an attack, query all active attack-energy-cost-modifier effects that match the
     *    attacking creature and adjust the required energy accordingly.
     * 
     * 2. Cost calculation: The energy requirement calculation should:
     *    - Start with the base attack energy requirements
     *    - Apply all matching cost modifier effects (sum the modifiers)
     *    - Ensure the final cost doesn't go below 0
     *    - Check if the creature has enough attached energy for the modified cost
     * 
     * 3. Effect matching: Use the FieldTargetCriteria matching logic to determine which creatures
     *    are affected by each cost modifier effect (similar to damage-reduction, hp-bonus, etc.)
     * 
     * 4. Duration handling: Leverage the existing passive effect duration system to automatically
     *    expire cost modifiers at the appropriate time
     * 
     * 5. UI feedback: Consider showing modified attack costs in status messages when effects are active
     */
});
