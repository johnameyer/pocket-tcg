import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../src/controllers/controllers.js';
import { MockCardRepository } from './mock-repository.js';
import { runBotGame } from './helpers/test-helpers.js';

/**
 * Full End-to-End Game Conservation Test
 * 
 * This test plays a complete game with bot handlers and verifies that:
 * 1. The game can complete successfully
 * 2. Card conservation is maintained after each action
 * 3. Energy counts never decrease unexpectedly
 */
describe('Full Game Conservation', () => {
    // Creatures, plus trainer cards that move cards between every zone
    const gameRepository = new MockCardRepository({
        creatures: {
            'basic-fire': {
                templateId: 'basic-fire',
                name: 'Basic Fire',
                maxHp: 70,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Strike', damage: 30, energyRequirements: [{ type: 'colorless', amount: 2 }] }],
            },
            'mid-fire': {
                templateId: 'mid-fire',
                name: 'Mid Fire',
                maxHp: 100,
                type: 'fire',
                previousStageName: 'Basic Fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Strike', damage: 50, energyRequirements: [{ type: 'colorless', amount: 2 }] }],
            },
            'top-fire': {
                templateId: 'top-fire',
                name: 'Top Fire',
                maxHp: 140,
                type: 'fire',
                previousStageName: 'Mid Fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Strike', damage: 70, energyRequirements: [{ type: 'colorless', amount: 3 }] }],
            },
            'basic-water': {
                templateId: 'basic-water',
                name: 'Basic Water',
                maxHp: 60,
                type: 'water',
                weakness: 'lightning',
                retreatCost: 1,
                attacks: [{
                    name: 'Rent',
                    damage: 20,
                    energyRequirements: [{ type: 'colorless', amount: 2 }],
                    effects: [{ type: 'move-cards', source: { type: 'create', templateIds: [ 'rental-item' ] }, destination: { location: 'hand' }}],
                }],
            },
        },
        supporters: {
            'self-shuffle': { templateId: 'self-shuffle', name: 'Self Shuffle', effects: [{ type: 'shuffle', target: 'self', shuffleHand: true, drawAfter: { type: 'constant', value: 3 }}] },
            'opponent-shuffle': { templateId: 'opponent-shuffle', name: 'Opponent Shuffle', effects: [{ type: 'shuffle', target: 'opponent', shuffleHand: true, drawAfter: { type: 'constant', value: 3 }}] },
            'hand-discard': { templateId: 'hand-discard', name: 'Hand Discard', effects: [{ type: 'move-cards', source: { type: 'multi-choice', chooser: 'opponent', player: 'opponent', location: 'hand', count: 1 }, destination: { location: 'discard' }}] },
            'hand-return': { templateId: 'hand-return', name: 'Hand Return', effects: [{ type: 'move-cards', source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', count: 1 }, destination: { location: 'deck', placement: 'shuffle' }}] },
        },
        items: {
            'rental-item': { templateId: 'rental-item', name: 'Rental Item', effects: [{ type: 'hp', amount: { type: 'constant', value: 10 }, target: { type: 'fixed', player: 'self', position: 'active' }, operation: 'heal' }] },
            'skip-evolution': { templateId: 'skip-evolution', name: 'Skip Evolution', effects: [{
                type: 'evolution-skip',
                fieldBase: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', fieldCriteria: { cardCriteria: { stage: 0 }}}},
                handEvolution: { type: 'single-choice', chooser: 'self', player: 'self', location: 'hand', criteria: { stage: 2 }},
            }] },
            'swap-item': { templateId: 'swap-item', name: 'Swap Item', effects: [{ type: 'swap-cards', discardAmount: { type: 'constant', value: 1 }, drawAmount: { type: 'constant', value: 1 }}] },
            'search-item': { templateId: 'search-item', name: 'Search Item', effects: [{ type: 'move-cards', source: { type: 'random', player: 'self', location: 'deck', criteria: { stage: 0 }, count: 1 }, destination: { location: 'hand' }}] },
            'bench-pull': { templateId: 'bench-pull', name: 'Bench Pull', effects: [{ type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', stage: 0 }, count: 1 }}] },
            'tool-removal': { templateId: 'tool-removal', name: 'Tool Removal', effects: [{ type: 'tool-discard', target: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field' }}}] },
        },
        tools: {
            'test-tool': { templateId: 'test-tool', name: 'Test Tool', effects: [{ type: 'passive', modifier: { type: 'hp-bonus', amount: { type: 'constant', value: 10 }, target: {}, duration: { type: 'while-in-play' }}}] },
        },
        stadiums: {
            'stadium-one': { templateId: 'stadium-one', name: 'Stadium One', effects: [] },
            'stadium-two': { templateId: 'stadium-two', name: 'Stadium Two', effects: [] },
        },
    });

    /**
     * A 20 card deck that exercises every zone: hand, deck, discard, field, tools and stadium
     */
    function createTestDeck(): string[] {
        return [
            'basic-fire', 'basic-fire', 'basic-fire', 'basic-water', 'basic-water', 'basic-water',
            'mid-fire', 'top-fire', 'top-fire',
            'self-shuffle', 'opponent-shuffle', 'hand-discard', 'hand-return',
            'skip-evolution', 'swap-item', 'search-item', 'tool-removal',
            'test-tool', 'stadium-one', 'bench-pull',
        ];
    }

    /**
     * The cards a player has been given that were not in their deck list, from the ledger of created cards
     */
    function collectCreatedInstanceIds(state: ControllerState<Controllers>, playerId: number): string[] {
        return state.cardInstances.created.filter(record => record.playerId === playerId).map(record => record.instanceId);
    }

    /**
     * Collect all card instance IDs for a player as an array (to detect duplicates)
     */
    function collectPlayerCardInstanceIds(state: ControllerState<Controllers>, playerId: number): string[] {
        const instanceIds: string[] = [];
        
        // Hand
        const hand = state.hand[playerId] || [];
        for (const card of hand) {
            instanceIds.push(card.instanceId);
        }
        
        // Deck
        const deck = state.deck[playerId] || [];
        for (const card of deck) {
            instanceIds.push(card.instanceId);
        }
        
        // Field
        const fieldCards = state.field?.creatures[playerId] || [];
        for (const card of fieldCards) {
            if (!card) {
                continue; 
            }
            // For InstancedFieldCard, all cards from evolution stack
            if (card.evolutionStack) {
                // Evolution stack contains both pre-evolution forms and evolution cards used
                for (const stackCard of card.evolutionStack) {
                    instanceIds.push(stackCard.instanceId);
                }
            }
        }
        
        // Discard
        const discard = state.discard[playerId] || [];
        for (const card of discard) {
            instanceIds.push(card.instanceId);
        }
        
        // Tools attached to this player's field
        for (const card of fieldCards) {
            const tool = card && state.tools.attachedTools[card.fieldInstanceId];
            if (tool) {
                instanceIds.push(tool.instanceId);
            }
        }
        
        // Stadium (if owned by this player)
        if (state.stadium?.activeStadium && state.stadium.activeStadium.owner === playerId) {
            instanceIds.push(state.stadium.activeStadium.instanceId);
        }
        
        return instanceIds;
    }

    /**
     * Count cards for a player using state inspection
     */
    function countPlayerCards(state: ControllerState<Controllers>, playerId: number): number {
        return collectPlayerCardInstanceIds(state, playerId).length;
    }

    /**
     * Count total energy for a player by type
     */
    function countPlayerEnergyByType(state: ControllerState<Controllers>, playerId: number): { [type: string]: number } {
        const energyByType: { [type: string]: number } = {};
        
        // Current energy
        const currentEnergy = state.energy.currentEnergy[playerId];
        if (currentEnergy) {
            energyByType[currentEnergy] = (energyByType[currentEnergy] || 0) + 1;
        }
        
        // Attached energy
        const fieldCards = state.field?.creatures[playerId] || [];
        for (const card of fieldCards) {
            if (!card) {
                continue; 
            }
            // Use fieldInstanceId to access attached energy
            const attached = state.energy.attachedEnergyByInstance[card.fieldInstanceId] || {};
            for (const [ type, count ] of Object.entries(attached)) {
                energyByType[type] = (energyByType[type] || 0) + (count as number);
            }
        }
        
        // Discarded energy
        const discarded = state.energy.discardedEnergy[playerId] || {};
        for (const [ type, count ] of Object.entries(discarded)) {
            energyByType[type] = (energyByType[type] || 0) + (count as number);
        }
        
        return energyByType;
    }

    /**
     * Count total energy for a player
     */
    function countPlayerEnergy(state: ControllerState<Controllers>, playerId: number): number {
        const energyByType = countPlayerEnergyByType(state, playerId);
        return Object.values(energyByType).reduce((sum: number, count) => sum + (count as number), 0);
    }

    // Replaces Math.random with a seeded generator so that every game can be replayed
    const originalRandom = Math.random;
    afterEach(() => {
        Math.random = originalRandom;
    });

    function seedRandom(seed: number): void {
        let value = seed;
        Math.random = () => {
            value = (value * 48271) % 2147483647;
            return value / 2147483647;
        };
    }

    // The most cards created for one player in any game played, to be sure the ledger is being exercised
    let createdCardCount = 0;

    function playGameCheckingConservation(): void {
        // Store initial instance IDs - these should NEVER change during the game
        let initialPlayer1InstanceIds: string[] | null = null;
        let initialPlayer2InstanceIds: string[] | null = null;
        let previousPlayer1EnergyByType: { [type: string]: number } = {};
        let previousPlayer2EnergyByType: { [type: string]: number } = {};
        let previousState: ControllerState<Controllers> | null = null;
        
        /**
         * Helper to check card conservation for a player
         */
        function checkPlayerCardConservation(playerId: number, playerName: string, currentState: ControllerState<Controllers>, step: number) {
            const currentInstanceIds = collectPlayerCardInstanceIds(currentState, playerId);
            const initialInstanceIds = playerId === 0 ? initialPlayer1InstanceIds : initialPlayer2InstanceIds;
            
            // Check for duplicates
            const uniqueIds = new Set(currentInstanceIds);
            if (uniqueIds.size !== currentInstanceIds.length) {
                const duplicates = currentInstanceIds.filter((id, index) => currentInstanceIds.indexOf(id) !== index);
                expect.fail(`${playerName} has duplicate instance IDs at step ${step}: ${duplicates.join(', ')}`);
            }
            
            // Cards in play and in every zone are the deck list plus whatever has been created
            const createdInstanceIds = collectCreatedInstanceIds(currentState, playerId);
            createdCardCount = Math.max(createdCardCount, createdInstanceIds.length);
            expect(currentInstanceIds.length).to.equal(20 + createdInstanceIds.length, 
                `${playerName} card count violated at step ${step}: expected 20 + ${createdInstanceIds.length} created, got ${currentInstanceIds.length}`);
            
            // Verify instance IDs never change from the start of the game
            if (initialInstanceIds) {
                const currentSet = new Set(currentInstanceIds);
                const initialSet = new Set([ ...initialInstanceIds, ...createdInstanceIds ]);
                
                const added = currentInstanceIds.filter(id => !initialSet.has(id));
                const missing = initialInstanceIds.filter(id => !currentSet.has(id));
                
                if (added.length > 0 || missing.length > 0) {
                    expect.fail(`${playerName} instance IDs changed at step ${step}: added [${added.join(', ')}], missing [${missing.join(', ')}]`);
                }
            }
        }
        
        /**
         * Helper to check energy conservation for a player
         */
        function checkPlayerEnergyConservation(playerId: number, playerName: string, currentState: ControllerState<Controllers>, step: number) {
            if (!previousState) {
                return; 
            }
            
            const currentEnergyByType = countPlayerEnergyByType(currentState, playerId);
            const previousEnergyByType = playerId === 0 ? previousPlayer1EnergyByType : previousPlayer2EnergyByType;
            
            // Energy should never decrease unexpectedly for any type
            for (const type of Object.keys(previousEnergyByType)) {
                const currentCount = currentEnergyByType[type] || 0;
                const previousCount = previousEnergyByType[type] || 0;
                if (currentCount < previousCount) {
                    // This is acceptable if there was a knockout
                    const hasDiscard = (currentState.discard[playerId]?.length || 0) > (previousState.discard[playerId]?.length || 0);
                    if (!hasDiscard) {
                        expect.fail(`${playerName} ${type} energy decreased without discard at step ${step}: ${previousCount} -> ${currentCount}`);
                    }
                }
            }
            
            // Update previous energy
            if (playerId === 0) {
                previousPlayer1EnergyByType = currentEnergyByType;
            } else {
                previousPlayer2EnergyByType = currentEnergyByType;
            }
        }
        
        runBotGame({
            customRepository: gameRepository,
            initialDecks: [ createTestDeck(), createTestDeck() ],
            integrityCheck: (currentState, step) => {
                // Capture initial instance IDs on first step
                if (!initialPlayer1InstanceIds) {
                    initialPlayer1InstanceIds = collectPlayerCardInstanceIds(currentState, 0);
                    initialPlayer2InstanceIds = collectPlayerCardInstanceIds(currentState, 1);
                }
                
                // Check card conservation for both players
                checkPlayerCardConservation(0, 'Player 1', currentState, step);
                checkPlayerCardConservation(1, 'Player 2', currentState, step);
                
                // Check energy conservation for both players
                checkPlayerEnergyConservation(0, 'Player 1', currentState, step);
                checkPlayerEnergyConservation(1, 'Player 2', currentState, step);
                
                previousState = currentState;
            },
        });
        
    }

    it('should maintain conservation throughout complete games', function() {
        this.timeout(60000);
        
        for (let seed = 1; seed <= 40; seed++) {
            seedRandom(seed);
            try {
                playGameCheckingConservation();
            } catch (error) {
                throw new Error(`Game with seed ${seed}: ${error instanceof Error ? error.message : error}`);
            }
        }

        expect(createdCardCount).to.be.greaterThan(0, 'Some game should have created a card, or the ledger was not checked');
    });
});
