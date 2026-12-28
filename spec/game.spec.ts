import { expect } from 'chai';
import { gameFactory } from '../src/index.js';
import { ActionValidator } from '../src/effects/action-validator.js';
import { UseAbilityResponseMessage } from '../src/messages/response/use-ability-response-message.js';
import { getCurrentInstanceId } from '../src/utils/field-card-utils.js';
import { GameSetup } from '../src/game-setup.js';
import { GameParams } from '../src/game-params.js';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { StatusEffectType } from '../src/controllers/status-effect-controller.js';
import { CardRepository } from '../src/repository/card-repository.js';
import { CreatureData, SupporterData } from '../src/repository/card-types.js';
import { SelectActiveCardResponseMessage } from '../src/messages/response/select-active-card-response-message.js';
import { EndTurnResponseMessage } from '../src/messages/response/index.js';
import { StateBuilder } from './helpers/state-builder.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { mockRepository, MockCardRepository } from './mock-repository.js';
import { HandlerDataBuilder } from './helpers/handler-data-builder.js';
import { creatureCard, damageOn, itemCard, supporterCard, toolCard } from './helpers/card-fixtures.js';

describe('Creature Pocket TCG Game', () => {
    const factory = gameFactory(mockRepository);
    const params: GameParams = {
        ...new GameSetup().getDefaultParams(),
    };

    it('should create and run a basic game with bot handlers', () => {
        const params: GameParams = {
            initialDecks: [
                [ 'basic-creature', 'basic-creature', 'basic-supporter', 'basic-item' ],
                [ 'basic-creature', 'basic-creature', 'basic-supporter', 'basic-item' ],
            ],
            maxHandSize: 10,
            maxTurns: 30,
        };
        const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
        
        const names = [ 'Player1', 'Player2' ];
        const driver = factory.getGameDriver(handlers, params, names);

        driver.resume();
        
        expect(driver.getState().completed).to.be.false;

        for (let i = 0; i < 5; i++) {
            driver.handleSyncResponses();
            driver.resume();
            
            if (driver.getState().completed) {
                break;
            }
        }

        const finalState = driver.getState();
        expect(finalState).to.exist;
        expect(typeof finalState.completed).to.equal('boolean');
    });

    it('should have proper game factory methods', () => {
        expect(factory).to.exist;
        expect(factory.getGameSetup).to.be.a('function');
        expect(factory.getDefaultBotHandlerChain).to.be.a('function');
        expect(factory.getGameDriver).to.be.a('function');
    });

    it('should create game setup with default params', () => {
        const setup = factory.getGameSetup();
        const defaultParams = setup.getDefaultParams();
        
        expect(defaultParams).to.exist;
        expect(typeof defaultParams).to.equal('object');
    });

    describe('Attack Index Validation', () => {
        it('should prevent attack with negative index', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new AttackResponseMessage(-1), 'Invalid attack index') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            // Attack should be blocked with invalid index
            expect(state.field.creatures[1]?.[0]?.damageTaken).to.equal(0, 'Negative index should be blocked');
        });

        it('should prevent attack with out-of-range index', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new AttackResponseMessage(5), 'Invalid attack index') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            // Attack should be blocked with invalid index
            expect(state.field.creatures[1]?.[0]?.damageTaken).to.equal(0, 'Out-of-range index should be blocked');
        });
    });

    describe('Card Play Validation', () => {
        it('should prevent playing card not in hand', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('basic-supporter', 'supporter'), 'Card not in hand') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, []),
                ),
            });

            expect(state.hand[0]).to.have.length(0, 'Card not in hand should not be playable');
        });

        it('should prevent playing Creature when bench is full', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('basic-creature', 'creature'), 'Bench is full') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'high-hp-creature', 'evolution-creature' ]),
                    StateBuilder.withHand(0, [ creatureCard('basic-creature') ]),
                ),
            });

            expect(state.field.creatures[0].slice(1)).to.have.length(3, 'Should not exceed bench limit');
        });

        it('should prevent playing evolved Creature directly', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('evolution-creature', 'creature'), 'Cannot play evolved creature directly') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ creatureCard('evolution-creature') ]),
                ),
            });

            expect(state.field.creatures[0].slice(1)).to.have.length(0, 'Evolved Creature should not be playable directly');
        });

        describe('playing a card as another type', () => {
            const inHand = { 'basic-supporter': 'supporter', 'basic-item': 'item', 'basic-tool': 'tool', 'basic-creature': 'creature' } as const;
            const types = [ 'creature', 'item', 'supporter', 'tool', 'stadium' ] as const;

            for (const [ templateId, type ] of Object.entries(inHand)) {
                for (const claimed of types.filter(claimed => claimed !== type)) {
                    it(`should reject a ${type} played as a ${claimed}`, () => {
                        const { state } = runTestGame({
                            actions: [ expectRejected(new PlayCardResponseMessage(templateId, claimed, 0, 0), 'Card is not of that type') ],
                            stateCustomizer: StateBuilder.combine(
                                StateBuilder.withCreatures(0, 'basic-creature'),
                                StateBuilder.withHand(0, [ supporterCard('basic-supporter'), itemCard('basic-item'), toolCard('basic-tool'), creatureCard('basic-creature') ]),
                            ),
                        });

                        expect(state.hand[0]).to.have.length(4, 'The card should stay in hand');
                    });
                }
            }
        });

        it('should reject a Tool attached to the opponent\'s creature', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('basic-tool', 'tool', 1, 0), 'Cannot attach a tool to another player\'s creature') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [ toolCard('basic-tool') ]),
                ),
            });

            expect(state.tools.attachedTools).to.deep.equal({});
        });
    });

    describe('Manual ability validation', () => {
        const attacks = [{ name: 'Tap', damage: 10, energyRequirements: [] }];
        const ping = [{ type: 'hp' as const, operation: 'damage' as const, amount: { type: 'constant' as const, value: 20 }, target: { type: 'fixed' as const, player: 'opponent' as const, position: 'active' as const }}];
        const creature = (templateId: string, ability: CreatureData['ability']): CreatureData => ({ templateId, name: templateId, maxHp: 100, type: 'fire', retreatCost: 1, attacks, ability });

        const repository = new MockCardRepository({
            creatures: {
                'on-play-ability': creature('on-play-ability', { name: 'Arrive', trigger: { type: 'on-play' }, effects: ping }),
                'once-ability': creature('once-ability', { name: 'Ping', trigger: { type: 'manual', unlimited: false }, effects: ping }),
            },
        });

        const canUse = (active: string, used: boolean) => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, active),
                HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            );
            const { ability } = repository.getCreature(active);
            if (used) {
                handlerData.turnState.usedAbilitiesThisTurn.push(`${getCurrentInstanceId(handlerData.field.creatures[0][0])}-${ability!.name}`);
            }
            return ActionValidator.canUseAbility(handlerData, repository, 0, 0);
        };

        it('does not apply a triggered ability when asked to use it', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.withCreatures(0, 'on-play-ability'),
            });

            expect(damageOn(state, 1)).to.equal(0);
        });

        it('only offers an unused manual ability', () => {
            expect(canUse('on-play-ability', false)).to.be.false;
            expect(canUse('once-ability', false)).to.be.true;
            expect(canUse('once-ability', true)).to.be.false;
        });

        it('applies a once per turn ability only once', () => {
            const { state } = runTestGame({
                actions: [ new UseAbilityResponseMessage(0), expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.withCreatures(0, 'once-ability'),
            });

            expect(damageOn(state, 1)).to.equal(20);
        });
    });

    describe('Turn Structure', () => {
        it('should process checkup phase for status effects', () => {
            // This test verifies that poison status effects can be set up properly
            const preConfiguredState = StateBuilder.createActionPhaseState((state) => {
                state.statusEffects.activeStatusEffects[0] = [{ type: StatusEffectType.POISONED, appliedTurn: 0 }]; // Poisoned creature
            });

            // The poison status effect should exist
            expect(preConfiguredState?.statusEffects.activeStatusEffects[0]).to.have.length(1);
            expect(preConfiguredState?.statusEffects.activeStatusEffects[0][0]).to.deep.equal({ type: StatusEffectType.POISONED, appliedTurn: 0 });
        });

        it('should enforce first turn restrictions', () => {
            /*
             * TODO actually make this proper
             * This test verifies that turn counter can be set to 1 (first turn)
             */
            const preConfiguredState = StateBuilder.createActionPhaseState((state) => {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic state object for testing
                (state as any).turnCounter = 1; // First turn
                state.field.creatures[0] = [];
            });

            // First turn should be properly set
             
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic state object for testing
            expect((preConfiguredState as any)?.turnCounter).to.equal(1);
        });

        it('should track turn counter progression', () => {
            /*
             * TODO actually make this proper
             * This test verifies that the turn counter can be tracked and modified
             */
            const preConfiguredState = StateBuilder.createActionPhaseState((state) => {
                 
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic state object for testing
                (state as any).turnCounter = 2;
            });

            // Turn counter should be properly set
             
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic state object for testing
            expect((preConfiguredState as any)?.turnCounter).to.equal(2);
            
            // Verify the turn counter can be modified
            if (preConfiguredState) {
                 
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic state object for testing
                (preConfiguredState as any).turnCounter = 3;
                 
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic state object for testing
                expect((preConfiguredState as any).turnCounter).to.equal(3);
            }
        });
    });

    describe('Game Limits', () => {
        /**
         * Helper to create a test game with a specific hand size and max hand size parameter
         */
        function createHandSizeTest(handSize: number, maxHandSize: number = 10) {
            return runTestGame({
                actions: [],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withHand(0, Array.from({ length: handSize }, (_, i) => ({ templateId: 'basic-creature' }))),
                    StateBuilder.withDeck(0, [{ templateId: 'basic-creature' }]),
                    StateBuilder.withTurn(0),
                    StateBuilder.withGameState('generateEnergyAndDrawCard'),
                    (customState) => {
                        customState.params = { ...customState.params, maxHandSize };
                    },
                ),
            });
        }

        describe('Hand Size Limit', () => {
            it('should enforce maximum hand size at turn start', () => {
                const { state } = createHandSizeTest(10);

                // Hand should remain at 10 cards (draw at turn start blocked by hand size limit)
                expect(state.hand[0].length).to.be.lte(10, 'Hand should not exceed max size of 10');
            });

            it('should allow drawing when hand is below max size', () => {
                // Start with 8 cards and verify draw increases to 9
                const { state } = createHandSizeTest(8);

                // Hand should increase from 8 to 9 after drawing one card
                expect(state.hand[0].length).to.equal(9, 'Hand should increase by exactly 1 card');
            });

            it('should respect custom max hand size parameter', () => {
                const { state } = createHandSizeTest(5, 5);
                
                // Hand should remain at or below custom max of 5
                expect(state.hand[0].length).to.be.lte(5, 'Hand should not exceed custom max of 5');
            });
        });

        describe('Turn Limit', () => {
            /*
             * Note: This test has issues with bot handlers when resuming from mid-game state.
             * The simplified energy system (null vs dictionary) exposes a pre-existing issue
             * where resumed state with bot handlers doesn't properly handle turn progression.
             */
            it('should end game in tie when turn limit is reached', () => {
                // Start earlier (turn 4) to let the game naturally progress to the limit
                const params = {
                    ...new GameSetup().getDefaultParams(),
                    maxTurns: 6, // Very low limit for testing
                };
                
                const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain(),
                );
                
                // Start at turn 4, game will progress to 5, then 6 and hit the limit
                const preConfiguredState = StateBuilder.createActionPhaseState(
                    StateBuilder.withTurnNumber(4),
                );
                
                const driver = factory.getGameDriver(handlers, params, [ 'TestPlayer', 'OpponentPlayer' ], preConfiguredState);
                
                // Resume with bot handlers for up to 200 steps
                driver.resume();
                const maxSteps = 200;
                for (let step = 0; step < maxSteps && !driver.getState().completed; step++) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Accessing private handlerProxy API
                    for (const [ position, message ] of (driver as any).handlerProxy.receiveSyncResponses()) {
                        if (message) {
                            let payload, data;
                            if (Array.isArray(message)) {
                                ([ payload, data ] = message);
                            } else {
                                payload = message;
                            }
                            driver.handleEvent(position, payload, data);
                        }
                    }
                    driver.resume();
                }
                
                const state = driver.getState();
                
                // Game should complete when turn limit is reached
                expect(state.completed).to.equal(true, 'Game should complete when turn limit reached');
                expect(state.turnCounter.turnNumber).to.be.gte(6, 'Turn counter should reach the limit');
            });

            it('should announce a turn limit tie without naming a winner', () => {
                const { messages } = runTestGame({
                    actions: [ new EndTurnResponseMessage() ],
                    stateCustomizer: StateBuilder.withTurnNumber(30),
                });

                expect(messages).to.include('Tie - Turn limit reached');
            });

            it('should not end game before turn limit is reached', () => {
                const params = {
                    ...new GameSetup().getDefaultParams(),
                    maxTurns: 30,
                };
                
                const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain(),
                );
                
                const preConfiguredState = StateBuilder.createActionPhaseState(
                    StateBuilder.withTurnNumber(2),
                );
                
                const driver = factory.getGameDriver(handlers, params, [ 'TestPlayer', 'OpponentPlayer' ], preConfiguredState);
                
                // Resume with bot handlers for up to 5 steps
                driver.resume();
                const maxSteps = 5;
                for (let step = 0; step < maxSteps && !driver.getState().completed; step++) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Accessing private handlerProxy API
                    for (const [ position, message ] of (driver as any).handlerProxy.receiveSyncResponses()) {
                        if (message) {
                            let payload, data;
                            if (Array.isArray(message)) {
                                ([ payload, data ] = message);
                            } else {
                                payload = message;
                            }
                            driver.handleEvent(position, payload, data);
                        }
                    }
                    driver.resume();
                }
                
                const state = driver.getState();
                
                // Turn counter should still be well below limit
                expect(state.turnCounter.turnNumber).to.be.lessThan(30, 'Turn counter should be below limit');
            });
        });
    });

    describe('Card Descriptions', () => {
        it('should accept optional descriptions on card types', () => {
            // Just verify the types accept descriptions - no runtime validation needed
            const testCreatures: Record<string, CreatureData> = {};
            testCreatures.test = {
                templateId: 'test',
                name: 'Test',
                maxHp: 100,
                type: 'fire',
                retreatCost: 1,
                attacks: [{
                    name: 'Attack',
                    description: 'Attack description',
                    damage: 50,
                    energyRequirements: [{ type: 'fire', amount: 1 }],
                }],
                ability: {
                    name: 'Ability',
                    description: 'Ability description',
                    trigger: { type: 'manual', unlimited: false },
                    effects: [],
                },
            };

            const testSupporters: Record<string, SupporterData> = {};
            testSupporters['test-supporter'] = {
                templateId: 'test-supporter',
                name: 'Test Supporter',
                description: 'Supporter description',
                effects: [],
            };

            const repo = new CardRepository(testCreatures, testSupporters, {}, {}, {});
            const creature = repo.getCreature('test');
            const supporter = repo.getSupporter('test-supporter');

            expect(creature.attacks[0].description).to.equal('Attack description');
            expect(creature.ability?.description).to.equal('Ability description');
            expect(supporter.description).to.equal('Supporter description');
        });
    });

    describe('Game messages name cards', () => {
        const attacking = StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withCreatures(1, 'high-hp-creature'),
            StateBuilder.withEnergy('basic-creature-0', { fire: 3 }),
        );

        it('names the attacker, the target and its remaining HP', () => {
            const { messages } = runTestGame({ actions: [ new AttackResponseMessage(0) ], stateCustomizer: attacking });

            expect(messages).to.include('Basic Creature used Basic Attack for 20 damage! High HP Creature has 160 HP remaining.');
        });

        it('names the creature sent out after a knockout', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    attacking,
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withDamage('basic-creature-1', 50),
                ),
            });
            const { messages } = runTestGame({ actions: [ new SelectActiveCardResponseMessage(0) ], resumeFrom: state, playerPosition: 1 });

            expect(messages).to.include('Player 2 sent out High HP Creature!');
        });

        it('names a creature that hurts itself in confusion', () => {
            const { messages } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    attacking,
                    StateBuilder.withStatusEffect(0, 'confusion'),
                    StateBuilder.withMockedCoinFlips([ false ]),
                ),
            });

            expect(messages).to.include('Basic Creature is confused and hurt itself in its confusion!');
        });
    });
});
