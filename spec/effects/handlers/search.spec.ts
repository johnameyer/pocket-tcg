import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';
import { SearchEffectHandler } from '../../../src/effects/handlers/search-effect-handler.js';
import { CardPlayedEffectContext } from '../../../src/effects/effect-context.js';
import { SearchEffect } from '../../../src/repository/effect-types.js';
import { HandlerDataBuilder } from '../../helpers/handler-data-builder.js';

describe('Search Effect', () => {
    describe('canApply', () => {
        const handler = new SearchEffectHandler();
        const mockRepository = new MockCardRepository();

        it('should return true when deck has cards', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withDeck(10),
            );

            const effect: SearchEffect = {
                type: 'search',
                source: { type: 'fixed', player: 'self', location: 'deck' },
                amount: { type: 'constant', value: 1 },
                destination: 'hand',
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Search', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);
            
            expect(result).to.be.true;
        });

        it('should return false for item when deck is empty', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withDeck(0),
            );

            const effect: SearchEffect = {
                type: 'search',
                source: { type: 'fixed', player: 'self', location: 'deck' },
                amount: { type: 'constant', value: 1 },
                destination: 'hand',
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Search', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);
            
            expect(result).to.be.false;
        });

        it('should return false for supporter when deck is empty', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withDeck(0),
            );

            const effect: SearchEffect = {
                type: 'search',
                source: { type: 'fixed', player: 'self', location: 'deck' },
                amount: { type: 'constant', value: 1 },
                destination: 'hand',
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Search', cardType: 'supporter' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);
            
            // Search effect cannot be applied if deck is empty, regardless of card type
            expect(result).to.be.false;
        });
    });

    const basicCreature = { templateId: 'basic-creature', type: 'creature' as const };
    const evolutionCreature = { templateId: 'evolution-creature', type: 'creature' as const };
    const basicItem = { templateId: 'basic-item', type: 'item' as const };
    const researchSupporter = { templateId: 'research-supporter', type: 'supporter' as const };
    const searchSupporter = { templateId: 'search-supporter', type: 'supporter' as const };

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
            'evolution-creature': {
                templateId: 'evolution-creature',
                name: 'Evolution Creature',
                maxHp: 120,
                type: 'fire',
                weakness: 'water',
                retreatCost: 2,
                previousStageName: 'Basic Creature',
                attacks: [{ name: 'Evolution Attack', damage: 40, energyRequirements: [{ type: 'fire', amount: 2 }] }],
            },
        },
        supporters: {
            'search-supporter': {
                templateId: 'search-supporter',
                name: 'Search Supporter',
                effects: [{
                    type: 'search',
                    source: { type: 'single-choice', chooser: 'self', player: 'self', location: 'deck', criteria: { cardType: 'creature' }},
                    amount: { type: 'constant', value: 1 },
                    destination: 'hand',
                }],
            },
            'multi-search-supporter': {
                templateId: 'multi-search-supporter',
                name: 'Multi Search Supporter',
                effects: [{
                    type: 'search',
                    source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'deck', criteria: { cardType: 'creature' }, count: 2 },
                    amount: { type: 'constant', value: 2 },
                    destination: 'hand',
                }],
            },
            'trainer-search-supporter': {
                templateId: 'trainer-search-supporter',
                name: 'Trainer Search Supporter',
                effects: [{
                    type: 'search',
                    source: { type: 'single-choice', chooser: 'self', player: 'self', location: 'deck', criteria: { cardType: 'trainer' }},
                    amount: { type: 'constant', value: 1 },
                    destination: 'hand',
                }],
            },
            'variable-search-supporter': {
                templateId: 'variable-search-supporter',
                name: 'Variable Search Supporter',
                effects: [{
                    type: 'search',
                    source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'deck', criteria: { cardType: 'creature' }, count: 999 },
                    amount: { type: 'player-context-resolved', source: 'hand-size', playerContext: 'self' },
                    destination: 'hand',
                }],
            },
            'until-tails-search-supporter': {
                templateId: 'until-tails-search-supporter',
                name: 'Until Tails Search Supporter',
                effects: [{
                    type: 'search',
                    source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'deck', criteria: { cardType: 'creature' }, count: 999 },
                    amount: { type: 'flip-until-tails', headsValue: 1 },
                    destination: 'hand',
                }],
            },
            'any-search-supporter': {
                templateId: 'any-search-supporter',
                name: 'Any Search Supporter',
                effects: [{
                    type: 'search',
                    source: { type: 'single-choice', chooser: 'self', player: 'self', location: 'deck' },
                    amount: { type: 'constant', value: 1 },
                    destination: 'hand',
                }],
            },
            'research-supporter': {
                templateId: 'research-supporter',
                name: 'Research Supporter',
                effects: [{ type: 'draw', amount: { type: 'constant', value: 2 }}],
            },
        },
        items: {
            'basic-item': {
                templateId: 'basic-item',
                name: 'Basic Item',
                effects: [{ type: 'hp', operation: 'heal', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'active' }}],
            },
        },
    });

    const multiSearchSupporter = { templateId: 'multi-search-supporter', type: 'supporter' as const };
    const trainerSearchSupporter = { templateId: 'trainer-search-supporter', type: 'supporter' as const };
    const variableSearchSupporter = { templateId: 'variable-search-supporter', type: 'supporter' as const };
    const anySearchSupporter = { templateId: 'any-search-supporter', type: 'supporter' as const };
    const untilTailsSearchSupporter = { templateId: 'until-tails-search-supporter', type: 'supporter' as const };

    it('should search deck for 1 basic creature (basic operation)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ searchSupporter ]),
                StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed search supporter');
        expect(state.hand[0].length).to.equal(1, 'Player 0 should have 1 card in hand (found basic creature)');
        expect(state.deck[0].length).to.equal(3, 'Player 0 deck should have 3 cards remaining');
        expect(state.hand[0][0].templateId).to.equal('basic-creature', 'Should have found basic creature');
    });

    it('should search for different card types (trainer)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('trainer-search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ trainerSearchSupporter ]),
                StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed trainer search supporter');
        expect(state.hand[0].length).to.equal(1, 'Player 0 should have 1 card in hand (found trainer)');
        expect(state.deck[0].length).to.equal(3, 'Player 0 deck should have 3 cards remaining');
        // Should find either the item or supporter (both are trainers)
        expect([ 'basic-item', 'research-supporter' ]).to.include(state.hand[0][0].templateId, 'Should have found a trainer card');
    });

    it('should search for different amounts (2 cards)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('multi-search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ multiSearchSupporter ]),
                StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed multi search supporter');
        expect(state.hand[0].length).to.equal(2, 'Player 0 should have 2 cards in hand (found 2 creatures)');
        expect(state.deck[0].length).to.equal(2, 'Player 0 deck should have 2 cards remaining');
        // Should find the 2 creature cards
        expect(state.hand[0].map(c => c.templateId).sort()).to.deep.equal([ 'basic-creature', 'evolution-creature' ], 'Should have found both creatures');
    });

    it('should search for variable amounts (based on hand size)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('variable-search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ variableSearchSupporter, basicItem, researchSupporter ]), // 3 cards total, so search for 3
                StateBuilder.withDeck(0, [ basicCreature, basicCreature, basicCreature, evolutionCreature ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed variable search supporter');
        expect(state.hand[0].length).to.equal(4, 'Player 0 should have 4 cards in hand (2 remaining + 2 found)');
        expect(state.deck[0].length).to.equal(2, 'Player 0 deck should have 2 cards remaining');
    });

    it('should search one card for each heads when flipping until tails', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('until-tails-search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ untilTailsSearchSupporter ]),
                StateBuilder.withDeck(0, [ basicCreature, basicCreature, basicCreature, evolutionCreature, basicItem ]),
                StateBuilder.withMockedCoinFlips([ true, true, false ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed until tails search supporter');
        expect(state.hand[0].length).to.equal(2, 'Player 0 should have 2 cards in hand (one per heads)');
        expect(state.deck[0].length).to.equal(3, 'Player 0 deck should have 3 cards remaining');
        expect(state.hand[0].every(card => card.type === 'creature')).to.be.true;
    });

    it('should search without card type filter (any card)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('any-search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ anySearchSupporter ]),
                StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed any search supporter');
        expect(state.hand[0].length).to.equal(1, 'Player 0 should have 1 card in hand (found any card)');
        expect(state.deck[0].length).to.equal(3, 'Player 0 deck should have 3 cards remaining');
        // Should find the first card in deck
        expect(state.hand[0][0].templateId).to.equal('basic-creature', 'Should have found first card in deck');
    });

    it('should cap search at available matching cards', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('multi-search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ multiSearchSupporter ]),
                StateBuilder.withDeck(0, [ basicCreature, basicItem, researchSupporter ]), // Only 1 creature, but effect wants 2
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed multi search supporter');
        expect(state.hand[0].length).to.equal(1, 'Player 0 should have 1 card in hand (only 1 creature available)');
        expect(state.deck[0].length).to.equal(2, 'Player 0 deck should have 2 cards remaining');
        expect(state.hand[0][0].templateId).to.equal('basic-creature', 'Should have found the only creature');
    });

    it('should not allow playing supporter when deck is empty', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ searchSupporter ]),
                StateBuilder.withDeck(0, []), // Empty deck
            ),
        });

        expect(getExecutedCount()).to.equal(0, 'Should not execute search supporter when deck is empty');
        expect(state.hand[0].length).to.equal(1, 'Player 0 should still have the supporter in hand');
        expect(state.deck[0].length).to.equal(0, 'Player 0 deck should remain empty');
    });

    it('should handle no matching cards gracefully', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('search-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ searchSupporter ]),
                StateBuilder.withDeck(0, [ basicItem, researchSupporter ]), // No basic creatures
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed search supporter');
        expect(state.hand[0].length).to.equal(0, 'Player 0 should have no cards in hand (no matching cards)');
        expect(state.deck[0].length).to.equal(2, 'Player 0 deck should remain unchanged');
    });
});
