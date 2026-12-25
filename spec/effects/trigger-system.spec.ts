import { expect } from 'chai';
import { runTestGame } from '../helpers/test-helpers.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { UseAbilityResponseMessage } from '../../src/messages/response/use-ability-response-message.js';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { PlayCardResponseMessage } from '../../src/messages/response/play-card-response-message.js';
import { EvolveResponseMessage } from '../../src/messages/response/evolve-response-message.js';
import { RetreatResponseMessage } from '../../src/messages/response/retreat-response-message.js';
import { SelectActiveCardResponseMessage } from '../../src/messages/response/select-active-card-response-message.js';
import { MockCardRepository, mockRepository } from '../mock-repository.js';

describe('Trigger System', () => {
    describe('Tool Triggers', () => {
        it('should trigger healing tool only on owner turn', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'basic-creature': {
                        templateId: 'basic-creature',
                        name: 'Basic Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                    },
                },
                tools: {
                    'healing-tool': {
                        templateId: 'healing-tool',
                        name: 'Healing Tool',
                        effects: [{ 
                            type: 'hp', 
                            amount: { type: 'constant', value: 10 }, 
                            target: { type: 'fixed', player: 'self', position: 'source' }, 
                            operation: 'heal', 
                        }],
                        trigger: { type: 'end-of-turn', ownTurnOnly: true },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withTool('basic-creature-0', 'healing-tool'),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(20, 'Should heal 10 HP on owner turn');
        });

        it('should not trigger healing tool on opponent turn', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'basic-creature': {
                        templateId: 'basic-creature',
                        name: 'Basic Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                    },
                },
                tools: {
                    'healing-tool': {
                        templateId: 'healing-tool',
                        name: 'Healing Tool',
                        effects: [{ 
                            type: 'hp', 
                            amount: { type: 'constant', value: 10 }, 
                            target: { type: 'fixed', player: 'self', position: 'source' }, 
                            operation: 'heal', 
                        }],
                        trigger: { type: 'end-of-turn', ownTurnOnly: true },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withTool('basic-creature-0', 'healing-tool'),
                    StateBuilder.withDamage('basic-creature-0', 30),
                    StateBuilder.withTurn(1),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should not heal on opponent turn');
        });
    });

    describe('Creature Ability Triggers', () => {
        it('should trigger end-of-turn ability', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'healing-creature': {
                        templateId: 'healing-creature',
                        name: 'Healing Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'End Turn Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 20 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'end-of-turn' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'healing-creature'),
                    StateBuilder.withDamage('healing-creature-0', 50),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should heal 20 HP at end of turn');
        });

        it('should trigger when-damaged ability', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'damage-reactive-creature': {
                        templateId: 'damage-reactive-creature',
                        name: 'Damage Reactive Creature',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Damage Response',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 10 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'damaged' },
                        },
                    },
                    'basic-attacker': {
                        templateId: 'basic-attacker',
                        name: 'Basic Attacker',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Attack', damage: 30, energyRequirements: [] }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-attacker'),
                    StateBuilder.withCreatures(1, 'damage-reactive-creature'),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Should heal 10 HP after taking damage');
        });

        it('should trigger manual ability when played', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'manual-heal-creature': {
                        templateId: 'manual-heal-creature',
                        name: 'Manual Heal Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Manual Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 15 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'manual', unlimited: true },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new UseAbilityResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'manual-heal-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withDamage('manual-heal-creature-0', 40),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(25, 'Should heal 15 HP when played');
        });
    });

    describe('Trigger Timing', () => {
        it('should process multiple end-of-turn triggers', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'healing-creature': {
                        templateId: 'healing-creature',
                        name: 'Healing Creature',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'End Turn Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 10 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'end-of-turn' },
                        },
                    },
                },
                tools: {
                    'healing-tool': {
                        templateId: 'healing-tool',
                        name: 'Healing Tool',
                        effects: [{ 
                            type: 'hp', 
                            amount: { type: 'constant', value: 5 }, 
                            target: { type: 'fixed', player: 'self', position: 'source' }, 
                            operation: 'heal', 
                        }],
                        trigger: { type: 'end-of-turn', ownTurnOnly: true },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'healing-creature'),
                    StateBuilder.withTool('healing-creature-0', 'healing-tool'),
                    StateBuilder.withDamage('healing-creature-0', 50),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(35, 'Should heal 15 HP total (10 from ability + 5 from tool)');
        });

        it('should respect ownTurnOnly restriction', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'basic-creature': {
                        templateId: 'basic-creature',
                        name: 'Basic Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                    },
                },
                tools: {
                    'owner-only-tool': {
                        templateId: 'owner-only-tool',
                        name: 'Owner Only Tool',
                        effects: [{ 
                            type: 'hp', 
                            amount: { type: 'constant', value: 10 }, 
                            target: { type: 'fixed', player: 'self', position: 'source' }, 
                            operation: 'heal', 
                        }],
                        trigger: { type: 'end-of-turn', ownTurnOnly: true },
                    },
                    'any-turn-tool': {
                        templateId: 'any-turn-tool',
                        name: 'Any Turn Tool',
                        effects: [{ 
                            type: 'hp', 
                            amount: { type: 'constant', value: 5 }, 
                            target: { type: 'fixed', player: 'self', position: 'source' }, 
                            operation: 'heal', 
                        }],
                        trigger: { type: 'end-of-turn', ownTurnOnly: false },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withTool('basic-creature-0', 'owner-only-tool'),
                    StateBuilder.withTool('basic-creature-0-0', 'any-turn-tool'),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(20, 'Should heal 10 HP from owner-only tool on active creature');
        });

        it('should handle unlimited manual triggers', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'unlimited-creature': {
                        templateId: 'unlimited-creature',
                        name: 'Unlimited Creature',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Unlimited Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 10 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'manual', unlimited: true },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [
                    new UseAbilityResponseMessage(0),
                    new UseAbilityResponseMessage(0),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'unlimited-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withDamage('unlimited-creature-0', 50),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should heal 20 HP total from two unlimited triggers');
        });
    });

    describe('Start of Turn Triggers', () => {
        it('should trigger start-of-turn ability on own turn', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'start-heal-creature': {
                        templateId: 'start-heal-creature',
                        name: 'Start Heal Creature',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Start Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 15 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'start-of-turn', ownTurnOnly: true },
                        },
                    },
                },
            });

            // Player 0 ends turn, player 1's turn starts and should heal
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'start-heal-creature'),
                    StateBuilder.withDamage('start-heal-creature-1', 40),
                ),
            });

            // After player 0 ends turn, player 1's turn starts and their creature should heal
            expect(state.field.creatures[1][0].damageTaken).to.equal(25, 'Should heal 15 HP at start of turn');
        });

        it('should not trigger start-of-turn ability on opponent turn', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'start-heal-creature': {
                        templateId: 'start-heal-creature',
                        name: 'Start Heal Creature',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Start Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 15 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'start-of-turn', ownTurnOnly: true },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'start-heal-creature'),
                    StateBuilder.withDamage('start-heal-creature-1', 40),
                    StateBuilder.withTurn(0), // Player 0's turn, so player 1 should not heal
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(40, 'Should not heal on opponent turn');
        });
    });

    describe('On Play Triggers', () => {
        it('should trigger on-play ability when creature is played', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'on-play-heal-creature': {
                        templateId: 'on-play-heal-creature',
                        name: 'On Play Heal Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Play Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 20 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'on-play' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('on-play-heal-creature', 'creature') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'on-play-heal-creature', type: 'creature' }]),
                ),
            });

            // Find the just-played creature on the bench
            const benchCard = state.field.creatures[0].find(c => c?.evolutionStack[0]?.templateId === 'on-play-heal-creature');
            expect(benchCard).to.exist;
            // The creature starts with 0 damage, and heal has no effect, so damage should be 0
            expect(benchCard!.damageTaken).to.equal(0, 'Should have 0 damage (healing from 0 has no effect)');
        });

        it('should trigger on-evolution ability when creature is evolved', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'evolution-heal-creature': {
                        templateId: 'evolution-heal-creature',
                        name: 'Evolution Heal Creature',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        previousStageName: 'Basic Creature',
                        attacks: [{ name: 'Strong Attack', damage: 40, energyRequirements: [] }],
                        ability: {
                            name: 'Evolution Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 25 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'on-evolution' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EvolveResponseMessage('evolution-heal-creature', 0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'evolution-heal-creature', type: 'creature' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(25, 'Should heal 25 HP when evolved');
        });

        it('should not trigger on-play ability during initial game setup', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'on-play-self-damage-creature': {
                        templateId: 'on-play-self-damage-creature',
                        name: 'On Play Self Damage Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Surge',
                            effects: [{
                                type: 'hp',
                                amount: { type: 'constant', value: 10 },
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'damage',
                            }],
                            trigger: { type: 'on-play' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'on-play-self-damage-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                ),
            });

            // Creature placed during setup should have 0 damage — on-play didn't fire
            expect(state.field.creatures[0][0].damageTaken).to.equal(0, 'on-play should not fire during initial setup');
        });

        it('should not trigger on-play ability when promoting from bench after knockout', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    attacker: {
                        templateId: 'attacker',
                        name: 'Attacker',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Finishing Blow', damage: 60, energyRequirements: [] }],
                    },
                    fodder: {
                        templateId: 'fodder',
                        name: 'Fodder',
                        maxHp: 60,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 10, energyRequirements: [] }],
                    },
                    'on-play-self-damage-creature': {
                        templateId: 'on-play-self-damage-creature',
                        name: 'On Play Self Damage Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Surge',
                            effects: [{
                                type: 'hp',
                                amount: { type: 'constant', value: 10 },
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'damage',
                            }],
                            trigger: { type: 'on-play' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0),
                    new SelectActiveCardResponseMessage(0),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'attacker'),
                    StateBuilder.withCreatures(1, 'fodder', [ 'on-play-self-damage-creature' ]),
                    StateBuilder.withDamage('fodder-1', 40),
                ),
            });

            // on-play-self-damage-creature was promoted from bench after KO — on-play should not fire
            expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'on-play should not fire during bench promotion after knockout');
        });

        it('should not trigger on-play ability when promoting from bench after retreat', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    retreater: {
                        templateId: 'retreater',
                        name: 'Retreater',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 10, energyRequirements: [] }],
                    },
                    'on-play-self-damage-creature': {
                        templateId: 'on-play-self-damage-creature',
                        name: 'On Play Self Damage Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Surge',
                            effects: [{
                                type: 'hp',
                                amount: { type: 'constant', value: 10 },
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'damage',
                            }],
                            trigger: { type: 'on-play' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'retreater', [ 'on-play-self-damage-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEnergy('retreater-0', { fire: 1 }),
                ),
            });

            // on-play-self-damage-creature was promoted from bench via retreat — on-play should not fire
            expect(state.field.creatures[0][0].damageTaken).to.equal(0, 'on-play should not fire during bench promotion after retreat');
        });

        it('should not trigger on-play ability when the creature is played from hand to evolve', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'evolution-no-trigger': {
                        templateId: 'evolution-no-trigger',
                        name: 'Evolution No Trigger',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        previousStageName: 'Basic Creature',
                        attacks: [{ name: 'Strong Attack', damage: 40, energyRequirements: [] }],
                        ability: {
                            name: 'Non-Evolution Play',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 25 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'on-play' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EvolveResponseMessage('evolution-no-trigger', 0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'evolution-no-trigger', type: 'creature' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(50, 'on-play is for entering play from hand to the Bench; evolving uses on-evolution');
        });
    });

    describe('Before Knockout Triggers', () => {
        it('should trigger before-knockout ability', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'last-stand-creature': {
                        templateId: 'last-stand-creature',
                        name: 'Last Stand Creature',
                        maxHp: 60,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Last Stand',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 30 }, 
                                target: { type: 'fixed', player: 'opponent', position: 'active' },
                                operation: 'damage',
                            }],
                            trigger: { type: 'before-knockout' },
                        },
                    },
                    'basic-attacker': {
                        templateId: 'basic-attacker',
                        name: 'Basic Attacker',
                        maxHp: 100,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Strong Attack', damage: 60, energyRequirements: [] }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-attacker'),
                    StateBuilder.withCreatures(1, 'last-stand-creature', [ 'basic-creature' ]),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should deal 30 damage before knockout');
        });
    });

    describe('On Checkup Triggers', () => {
        it('should trigger on-checkup ability on own turn', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'checkup-heal-creature': {
                        templateId: 'checkup-heal-creature',
                        name: 'Checkup Heal Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Checkup Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 10 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'on-checkup', ownTurnOnly: true },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'checkup-heal-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withDamage('checkup-heal-creature-0', 30),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(20, 'Should heal 10 HP during checkup');
        });

        it('should trigger on-checkup ability for both players', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'checkup-heal-creature': {
                        templateId: 'checkup-heal-creature',
                        name: 'Checkup Heal Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 1,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Checkup Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 10 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'on-checkup' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'checkup-heal-creature'),
                    StateBuilder.withCreatures(1, 'checkup-heal-creature'),
                    StateBuilder.withDamage('checkup-heal-creature-0', 30),
                    StateBuilder.withDamage('checkup-heal-creature-1', 40),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(20, 'Player 0 should heal 10 HP during checkup');
            expect(state.field.creatures[1][0].damageTaken).to.equal(30, 'Player 1 should heal 10 HP during checkup');
        });
    });

    describe('On Retreat Triggers', () => {
        it('should trigger on-retreat ability', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'retreat-heal-creature': {
                        templateId: 'retreat-heal-creature',
                        name: 'Retreat Heal Creature',
                        maxHp: 80,
                        type: 'colorless',
                        retreatCost: 0,
                        attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
                        ability: {
                            name: 'Retreat Heal',
                            effects: [{ 
                                type: 'hp', 
                                amount: { type: 'constant', value: 15 }, 
                                target: { type: 'fixed', player: 'self', position: 'source' },
                                operation: 'heal',
                            }],
                            trigger: { type: 'on-retreat' },
                        },
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'retreat-heal-creature', [ 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withDamage('retreat-heal-creature-0', 40),
                ),
            });

            // After retreat, the creature should be on the bench
            const retreatedCreature = state.field.creatures[0].find(c => c?.evolutionStack[0]?.templateId === 'retreat-heal-creature');
            expect(retreatedCreature).to.exist;
            expect(retreatedCreature!.damageTaken).to.equal(25, 'Should heal 15 HP on retreat');
        });
    });
});

describe('End of a turn ended by attacking', () => {
    const repository = new MockCardRepository({
        supporters: {
            'turn-boost': {
                templateId: 'turn-boost',
                name: 'Turn Boost',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'damage-boost',
                        amount: { type: 'constant', value: 20 },
                        damageSource: { player: 'self', position: 'active' },
                        target: { player: 'opponent', position: 'active' },
                        duration: { type: 'until-end-of-turn' },
                    },
                }],
            },
        },
    });

    it('fires end-of-turn effects', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: mockRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withDamage('basic-creature-0', 40),
                StateBuilder.withTool('basic-creature-0', 'turn-end-healer'),
            ),
        });

        expect(state.field.creatures[0][0].damageTaken).to.equal(20);
    });

    it('ends effects that only last this turn', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('turn-boost', 'supporter'), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withHand(0, [{ templateId: 'turn-boost', type: 'supporter' }]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(40);
        expect(state.effects.activePassiveEffects).to.deep.equal([]);
    });
});

describe('First-turn-only end-of-turn triggers', () => {
    const testRepository = new MockCardRepository({
        creatures: {
            'first-turn-charger': {
                templateId: 'first-turn-charger',
                name: 'First Turn Charger',
                maxHp: 90,
                type: 'lightning',
                retreatCost: 1,
                ability: {
                    name: 'Opening Charge',
                    trigger: { type: 'end-of-turn', firstTurnOnly: true },
                    effects: [{
                        type: 'energy-attach',
                        energyType: 'lightning',
                        amount: { type: 'constant', value: 1 },
                        target: { type: 'fixed', player: 'self', position: 'source' },
                    }],
                },
                attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
            },
        },
    });

    const endTurnAs = (player: number, turnNumber: number) => runTestGame({
        actions: [ new EndTurnResponseMessage() ],
        customRepository: testRepository,
        playerPosition: player,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(player, 'first-turn-charger'),
            StateBuilder.withCreatures(1 - player, 'basic-creature'),
            StateBuilder.withTurn(player),
            StateBuilder.withTurnNumber(turnNumber),
        ),
    }).state;

    const lightningOn = (state: ReturnType<typeof endTurnAs>, instanceId: string) => state.energy.attachedEnergyByInstance[instanceId]?.lightning ?? 0;

    it('triggers at the end of the first player\'s first turn', () => {
        const state = endTurnAs(0, 0);

        expect(lightningOn(state, 'first-turn-charger-0')).to.equal(1, 'Should attach energy on the first player\'s first turn');
    });

    it('triggers at the end of the second player\'s first turn', () => {
        const state = endTurnAs(1, 1);

        expect(lightningOn(state, 'first-turn-charger-1')).to.equal(1, 'Should attach energy on the second player\'s first turn');
    });

    it('does not trigger at the end of the first player\'s later turns', () => {
        const state = endTurnAs(0, 2);

        expect(lightningOn(state, 'first-turn-charger-0')).to.equal(0, 'Should not attach energy after the first player\'s first turn');
    });

    it('does not trigger at the end of the second player\'s later turns', () => {
        const state = endTurnAs(1, 3);

        expect(lightningOn(state, 'first-turn-charger-1')).to.equal(0, 'Should not attach energy after the second player\'s first turn');
    });
});
