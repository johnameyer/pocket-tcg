import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { ScriptedResponse } from '../../../src/testing/scripted-responses.js';
import { MockCardRepository } from '../../mock-repository.js';
import { EffectValidator } from '../../../src/effects/effect-validator.js';
import { CardPlayedEffectContext } from '../../../src/effects/effect-context.js';
import { MoveCardsEffect } from '../../../src/repository/effect-types.js';
import { HandlerDataBuilder } from '../../helpers/handler-data-builder.js';

/*
 * Searching a deck or discard pile is a move-cards effect with a random source and the hand as destination.
 */
describe('Searching with move-cards', () => {
    describe('whether it can be applied', () => {
        const mockRepository = new MockCardRepository();
        const deckSearch: MoveCardsEffect = {
            type: 'move-cards',
            source: { type: 'random', player: 'self', location: 'deck', count: 1 },
            destination: { location: 'hand' },
        };
        const context: CardPlayedEffectContext = { type: 'card-played', sourcePlayer: 0, effectName: 'Test Search', cardType: 'item' };

        it('can be applied when the deck has cards', () => {
            const handlerData = HandlerDataBuilder.default(HandlerDataBuilder.withDeck(10));

            expect(EffectValidator.canApplyEffect(deckSearch, handlerData, context, mockRepository)).to.be.true;
        });

        it('can\'t be applied when the deck is empty', () => {
            const handlerData = HandlerDataBuilder.default(HandlerDataBuilder.withDeck(0));

            expect(EffectValidator.canApplyEffect(deckSearch, handlerData, context, mockRepository)).to.be.false;
        });
    });

    const basicCreature = { templateId: 'basic-creature', type: 'creature' as const };
    const evolutionCreature = { templateId: 'evolution-creature', type: 'creature' as const };
    const waterCreature = { templateId: 'water-creature', type: 'creature' as const };
    const basicItem = { templateId: 'basic-item', type: 'item' as const };
    const researchSupporter = { templateId: 'research-supporter', type: 'supporter' as const };
    const supporter = (templateId: string) => ({ templateId, type: 'supporter' as const });

    const deckSearch = (templateId: string, name: string, source: MoveCardsEffect['source']) => ({
        templateId,
        name,
        effects: [{ type: 'move-cards' as const, source, destination: { location: 'hand' as const }}],
    });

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
            'water-creature': {
                templateId: 'water-creature',
                name: 'Water Creature',
                maxHp: 70,
                type: 'water',
                weakness: 'lightning',
                retreatCost: 1,
                attacks: [{ name: 'Splash', damage: 10, energyRequirements: [{ type: 'water', amount: 1 }] }],
            },
        },
        supporters: {
            'search-supporter': deckSearch('search-supporter', 'Search Supporter', { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', stage: 0 }, count: 1 }),
            'multi-search-supporter': deckSearch('multi-search-supporter', 'Multi Search Supporter', { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature' }, count: 2 }),
            'trainer-search-supporter': deckSearch('trainer-search-supporter', 'Trainer Search Supporter', { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'trainer' }, count: 1 }),
            'variable-search-supporter': deckSearch('variable-search-supporter', 'Variable Search Supporter', {
                type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature' },
                count: { type: 'player-context-resolved', source: 'hand-size', playerContext: 'self' },
            }),
            'until-tails-search-supporter': deckSearch('until-tails-search-supporter', 'Until Tails Search Supporter', {
                type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature' },
                count: { type: 'flip-until-tails', headsValue: 1 },
            }),
            'any-search-supporter': deckSearch('any-search-supporter', 'Any Search Supporter', { type: 'random', player: 'self', location: 'deck', count: 1 }),
            // Fisher: flip 3 coins; for each heads, a random Water creature from your discard pile into your hand
            'discard-fisher': deckSearch('discard-fisher', 'Discard Fisher', {
                type: 'random', player: 'self', location: 'discard', criteria: { cardType: 'creature', isType: 'water' },
                count: { type: 'coin-flip', headsValue: 1, tailsValue: 0, flipCount: 3 },
            }),
            'research-supporter': {
                templateId: 'research-supporter',
                name: 'Research Supporter',
                effects: [{ type: 'draw', amount: { type: 'constant', value: 2 }}],
            },
        },
        items: {
            // Fishing Net: a random basic Water creature from your discard pile into your hand
            'discard-net': deckSearch('discard-net', 'Discard Net', { type: 'random', player: 'self', location: 'discard', criteria: { cardType: 'creature', stage: 0, isType: 'water' }, count: 1 }),
            'basic-item': {
                templateId: 'basic-item',
                name: 'Basic Item',
                effects: [{ type: 'hp', operation: 'heal', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'active' }}],
            },
        },
    });

    const script = (playResponse: ScriptedResponse, customizers: Parameters<typeof StateBuilder.combine>) => runTestGame({
        actions: [ playResponse ],
        customRepository: testRepository,
        stateCustomizer: StateBuilder.combine(StateBuilder.withCreatures(0, 'basic-creature'), ...customizers),
    });
    const play = (templateId: string, type: 'supporter' | 'item', ...customizers: Parameters<typeof StateBuilder.combine>) => script(new PlayCardResponseMessage(templateId, type), customizers);
    const playRefused = (templateId: string, type: 'supporter' | 'item', ...customizers: Parameters<typeof StateBuilder.combine>) => script(expectRejected(new PlayCardResponseMessage(templateId, type), `${type === 'supporter' ? 'Supporter' : 'Item'} effects cannot be applied`), customizers);

    it('puts a matching card from the deck into hand', () => {
        const { state, getExecutedCount } = play('search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('search-supporter') ]),
            StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
        );

        expect(getExecutedCount()).to.equal(1, 'Should have played the supporter');
        expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-creature' ], 'The only basic creature should be found');
        expect(state.deck[0].length).to.equal(3);
    });

    it('finds trainer cards', () => {
        const { state } = play('trainer-search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('trainer-search-supporter') ]),
            StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
        );

        expect(state.hand[0].length).to.equal(1);
        expect([ 'basic-item', 'research-supporter' ]).to.include(state.hand[0][0].templateId, 'Should have found a trainer card');
    });

    it('finds several cards', () => {
        const { state } = play('multi-search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('multi-search-supporter') ]),
            StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
        );

        expect(state.hand[0].map(card => card.templateId).sort()).to.deep.equal([ 'basic-creature', 'evolution-creature' ]);
        expect(state.deck[0].length).to.equal(2);
    });

    it('finds as many cards as a value gives (hand size)', () => {
        const { state } = play('variable-search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('variable-search-supporter'), basicItem, researchSupporter ]),
            StateBuilder.withDeck(0, [ basicCreature, basicCreature, basicCreature, evolutionCreature ]),
        );

        expect(state.hand[0].length).to.equal(4, '2 cards left in hand and 2 found');
        expect(state.deck[0].length).to.equal(2);
    });

    it('finds one card for each heads when flipping until tails', () => {
        const { state, getExecutedCount } = play('until-tails-search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('until-tails-search-supporter') ]),
            StateBuilder.withDeck(0, [ basicCreature, basicCreature, basicCreature, evolutionCreature, basicItem ]),
            StateBuilder.withMockedCoinFlips([ true, true, false ]),
        );

        expect(getExecutedCount()).to.equal(1, 'Should have played the supporter');
        expect(state.hand[0].length).to.equal(2, 'One card found per heads');
        expect(state.deck[0].length).to.equal(3);
        expect(state.hand[0].every(card => card.type === 'creature')).to.be.true;
    });

    it('picks at random from every card when there are no criteria', () => {
        const { state } = play('any-search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('any-search-supporter') ]),
            StateBuilder.withDeck(0, [ basicCreature, evolutionCreature, basicItem, researchSupporter ]),
            StateBuilder.withMockedRandomSelections([ 2 ]),
        );

        expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-item' ], 'Should take the randomly picked card');
        expect(state.deck[0].length).to.equal(3);
    });

    it('finds only as many as match', () => {
        const { state } = play('multi-search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('multi-search-supporter') ]),
            StateBuilder.withDeck(0, [ basicCreature, basicItem, researchSupporter ]),
        );

        expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-creature' ]);
        expect(state.deck[0].length).to.equal(2);
    });

    it('can\'t be played when the deck is empty', () => {
        const { state, getExecutedCount } = playRefused('search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('search-supporter') ]),
            StateBuilder.withDeck(0, []),
        );

        expect(getExecutedCount()).to.equal(0);
        expect(state.hand[0].length).to.equal(1, 'The supporter should stay in hand');
    });

    it('finds nothing when nothing in the deck matches', () => {
        const { state, getExecutedCount } = play('search-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('search-supporter') ]),
            StateBuilder.withDeck(0, [ basicItem, researchSupporter ]),
        );

        expect(getExecutedCount()).to.equal(1, 'The deck is hidden, so the supporter can still be played');
        expect(state.hand[0].length).to.equal(0);
        expect(state.deck[0].length).to.equal(2);
    });

    describe('searching the discard pile', () => {
        it('puts a matching card from the discard pile into hand', () => {
            const { state } = play('discard-net', 'item',
                StateBuilder.withHand(0, [{ templateId: 'discard-net', type: 'item' }]),
                StateBuilder.withDiscard(0, [ basicCreature, waterCreature ]),
            );

            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'water-creature' ]);
            expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ 'basic-creature', 'discard-net' ]);
        });

        it('can\'t be played when nothing in the discard pile matches', () => {
            const { state, getExecutedCount } = playRefused('discard-net', 'item',
                StateBuilder.withHand(0, [{ templateId: 'discard-net', type: 'item' }]),
                StateBuilder.withDiscard(0, [ basicCreature, basicItem ]),
            );

            expect(getExecutedCount()).to.equal(0, 'The discard pile is public, so a search that would find nothing is not allowed');
            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'discard-net' ]);
        });

        it('finds one matching card for each heads', () => {
            const { state } = play('discard-fisher', 'supporter',
                StateBuilder.withHand(0, [ supporter('discard-fisher') ]),
                StateBuilder.withDiscard(0, [ waterCreature, basicCreature, waterCreature, waterCreature ]),
                StateBuilder.withMockedCoinFlips([ true, false, true ]),
            );

            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'water-creature', 'water-creature' ], 'Two heads find two Water creatures');
        });

        it('can\'t be played when no Water creature is in the discard pile', () => {
            const { state, getExecutedCount } = playRefused('discard-fisher', 'supporter',
                StateBuilder.withHand(0, [ supporter('discard-fisher') ]),
                StateBuilder.withDiscard(0, [ basicCreature ]),
            );

            expect(getExecutedCount()).to.equal(0);
            expect(state.hand[0].length).to.equal(1);
        });
    });
});
