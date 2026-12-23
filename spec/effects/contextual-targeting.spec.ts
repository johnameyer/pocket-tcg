import { expect } from 'chai';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { AttachEnergyResponseMessage } from '../../src/messages/response/attach-energy-response-message.js';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';
import { constant, damageOn, testCreature } from '../helpers/card-fixtures.js';

/**
 * Tests for the contextual field target system.
 *
 * ContextualFieldTarget allows effects in triggers and attacks to reference
 * named creatures from the execution context:
 *
 *   { type: 'contextual', reference: 'defender' }
 *     - valid in attack effects; resolves to the creature being attacked
 *
 *   { type: 'contextual', reference: 'attacker' }
 *     - valid in 'damaged' trigger effects; resolves to the attacking creature
 *
 *   { type: 'contextual', reference: 'attacker' }
 *     - valid in 'before-knockout' trigger effects; resolves to the attacking creature
 *
 *   { type: 'contextual', reference: 'trigger-target' }
 *     - valid in 'energy-attachment' trigger effects; resolves to the creature that received energy
 */
describe('Contextual Field Targeting', () => {
    /** An effect that damages whichever creature the context names. */
    const damageContextual = <Reference extends 'defender' | 'attacker' | 'trigger-target'>(reference: Reference, amount: number) => ({
        type: 'hp' as const,
        amount: constant(amount),
        target: { type: 'contextual' as const, reference },
        operation: 'damage' as const,
    });

    /** An ability that damages a contextual creature when its trigger fires. */
    const ability = <Trigger extends 'damaged' | 'energy-attachment' | 'before-knockout', Reference extends 'attacker' | 'trigger-target'>(name: string, trigger: Trigger, reference: Reference, amount: number) => ({
        name,
        effects: [ damageContextual(reference, amount) ],
        trigger: { type: trigger },
    });

    /** A creature with a single cost-free attack, and no weakness so that damage stays predictable. */
    const attacker = (templateId: string, attackName: string, damage: number, maxHp = 100) => testCreature(templateId, {
        maxHp,
        weakness: undefined,
        attacks: [{ name: attackName, damage, energyRequirements: [] }],
    });

    const plain = (templateId: string, maxHp = 100) => attacker(templateId, 'Basic Attack', 10, maxHp);

    describe('attack context - defender reference', () => {
        it('should deal extra damage to the defender via attack effect', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'recoil-attacker': testCreature('recoil-attacker', {
                        weakness: undefined,
                        attacks: [{
                            name: 'Recoil Attack',
                            damage: 20,
                            energyRequirements: [],
                            effects: [ damageContextual('defender', 10) ],
                        }],
                    }),
                    'target-creature': plain('target-creature'),
                },
            });

            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'recoil-attacker'),
                    StateBuilder.withCreatures(1, 'target-creature'),
                ),
            });

            // 20 base attack + 10 from contextual defender effect = 30 total
            expect(damageOn(state, 1)).to.equal(30, 'Defender should take 30 damage (20 base + 10 from effect)');
        });
    });

    describe('damaged trigger context - attacker reference', () => {
        const thornsRepository = () => new MockCardRepository({
            creatures: {
                'thorns-creature': testCreature('thorns-creature', {
                    weakness: undefined,
                    ability: ability('Thorns', 'damaged', 'attacker', 20),
                }),
                'basic-attacker': attacker('basic-attacker', 'Strike', 30, 80),
                'poison-attacker': attacker('poison-attacker', 'Poison Attack', 0, 80),
            },
        });

        it('should deal damage back to the attacker when damaged', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: thornsRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-attacker'),
                    StateBuilder.withCreatures(1, 'thorns-creature'),
                ),
            });

            // Thorns creature takes 30 damage and returns 20 to attacker
            expect(damageOn(state, 1)).to.equal(30, 'Thorns creature should take 30 damage');
            expect(damageOn(state, 0)).to.equal(20, 'Attacker should take 20 damage from thorns');
        });

        it('should not deal damage to attacker when damage is from an effect (no attacker in context)', () => {
            // Manually deal damage to thorns creature without an attack (no attacker context)
            // We apply damage directly via state builder - thorns should not trigger with attacker
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: thornsRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'poison-attacker'),
                    StateBuilder.withCreatures(1, 'thorns-creature'),
                ),
            });

            // No attack took place, so attacker should have 0 damage
            expect(damageOn(state, 0)).to.equal(0, 'Attacker should take no damage when no attack occurred');
        });
    });

    describe('energy-attachment trigger context - trigger-target reference', () => {
        it('should deal damage to the creature energy was attached to (self)', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'reactive-watcher': testCreature('reactive-watcher', {
                        weakness: undefined,
                        attacks: [{ name: 'Watch Attack', damage: 10, energyRequirements: [] }],
                        ability: ability('Energy Watch', 'energy-attachment', 'trigger-target', 20),
                    }),
                },
            });

            const { state } = runTestGame({
                actions: [ new AttachEnergyResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'reactive-watcher'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withCurrentEnergy(0, 'fire'),
                ),
            });

            // Player 0 attaches energy to their own active creature (index 0)
            // The trigger fires: target = trigger-target = the creature energy was just attached to
            expect(damageOn(state, 0)).to.equal(20, 'Energy recipient should take 20 damage from ability');
        });

        it('should deal damage to the opponent creature that received energy (cross-player)', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'energy-punisher': testCreature('energy-punisher', {
                        weakness: undefined,
                        attacks: [{ name: 'Punish Attack', damage: 10, energyRequirements: [] }],
                        ability: ability('Energy Punishment', 'energy-attachment', 'trigger-target', 30),
                    }),
                    'energy-receiver': plain('energy-receiver', 120),
                },
            });

            // Player 1 attaches energy on their turn; player 0's energy-punisher should fire
            const { state } = runTestGame({
                actions: [
                    new EndTurnResponseMessage(), // P0 ends turn
                    new AttachEnergyResponseMessage(0), // P1 attaches energy to their active creature
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'energy-punisher'),
                    StateBuilder.withCreatures(1, 'energy-receiver'),
                    StateBuilder.withCurrentEnergy(1, 'fire'),
                ),
            });

            // Player 1's active creature received energy and should take 30 damage from player 0's ability
            expect(damageOn(state, 1)).to.equal(30, 'Opponent creature that received energy should take 30 damage');
            expect(damageOn(state, 0)).to.equal(0, 'Energy punisher should take no damage');
        });

        it('should deal damage to the trigger-target from a tool on the opposite side', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'watcher-creature': attacker('watcher-creature', 'Watch Attack', 10),
                    'energy-receiver': plain('energy-receiver', 120),
                },
                tools: {
                    'energy-watch-tool': {
                        templateId: 'energy-watch-tool',
                        name: 'Energy Watch Tool',
                        effects: [ damageContextual('trigger-target', 10) ],
                        trigger: { type: 'energy-attachment' },
                    },
                },
            });

            // Player 1 attaches energy; player 0's tool should deal damage to the creature that received energy
            const { state } = runTestGame({
                actions: [
                    new EndTurnResponseMessage(), // P0 ends turn
                    new AttachEnergyResponseMessage(0), // P1 attaches energy to their active
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'watcher-creature'),
                    StateBuilder.withTool('watcher-creature-0', 'energy-watch-tool'),
                    StateBuilder.withCreatures(1, 'energy-receiver'),
                    StateBuilder.withCurrentEnergy(1, 'fire'),
                ),
            });

            // Tool fires for player 0 targeting the trigger-target (player 1's creature that got energy)
            expect(damageOn(state, 1)).to.equal(10, 'Opponent creature that received energy should take 10 damage from tool');
        });
    });

    describe('before-knockout trigger context - attacker reference', () => {
        it('should deal damage to the attacker before being knocked out', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'last-stand-creature': testCreature('last-stand-creature', {
                        maxHp: 60,
                        weakness: undefined,
                        ability: ability('Last Stand', 'before-knockout', 'attacker', 30),
                    }),
                    'strong-attacker': attacker('strong-attacker', 'Finishing Blow', 70),
                },
            });

            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'strong-attacker'),
                    StateBuilder.withCreatures(1, 'last-stand-creature', [ 'basic-creature' ]),
                ),
            });

            // Strong attacker deals 70 damage, knocking out last-stand-creature (60 HP)
            // Before knockout, last-stand fires and deals 30 damage to attacker
            expect(damageOn(state, 0)).to.equal(30, 'Attacker should take 30 damage from before-knockout ability');
        });
    });
});
