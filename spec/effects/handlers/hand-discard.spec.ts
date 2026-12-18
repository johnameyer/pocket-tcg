import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { SelectCardResponseMessage } from '../../../src/messages/response/select-card-response-message.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { ScriptedResponse } from '../../../src/testing/scripted-responses.js';
import { MockCardRepository } from '../../mock-repository.js';
import { isPendingCardSelection } from '../../../src/effects/pending-selection-types.js';
import { MoveCardsEffect } from '../../../src/repository/effect-types.js';

/*
 * Discarding from a hand, or shuffling hand cards into a deck, is a move-cards effect with a hand as its source.
 */
describe('Discarding from hand with move-cards', () => {
    const basicCreature = { templateId: 'basic-creature', type: 'creature' as const };
    const highHpCreature = { templateId: 'high-hp-creature', type: 'creature' as const };
    const basicItem = { templateId: 'basic-item', type: 'item' as const };
    const researchSupporter = { templateId: 'research-supporter', type: 'supporter' as const };
    const supporter = (templateId: string) => ({ templateId, type: 'supporter' as const });

    const card = (templateId: string, name: string, ...effects: MoveCardsEffect[]) => ({ templateId, name, effects });
    const toDiscard = { location: 'discard' as const };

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
                maxHp: 140,
                type: 'water',
                weakness: 'grass',
                retreatCost: 2,
                attacks: [{ name: 'Water Attack', damage: 30, energyRequirements: [{ type: 'water', amount: 2 }] }],
            },
        },
        supporters: {
            'discard-supporter': card('discard-supporter', 'Discard Supporter', {
                type: 'move-cards', source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', count: 2 }, destination: toDiscard,
            }),
            'opponent-discard-supporter': card('opponent-discard-supporter', 'Opponent Discard Supporter', {
                type: 'move-cards', source: { type: 'multi-choice', chooser: 'opponent', player: 'opponent', location: 'hand', count: 3 }, destination: toDiscard,
            }),
            'both-discard-supporter': card('both-discard-supporter', 'Both Discard Supporter',
                { type: 'move-cards', source: { type: 'random', player: 'self', location: 'hand', count: 1 }, destination: toDiscard },
                { type: 'move-cards', source: { type: 'random', player: 'opponent', location: 'hand', count: 1 }, destination: toDiscard },
            ),
            'shuffle-discard-supporter': card('shuffle-discard-supporter', 'Shuffle Discard Supporter', {
                type: 'move-cards', source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', count: 2 }, destination: { location: 'deck', placement: 'shuffle' },
            }),
            'variable-discard-supporter': card('variable-discard-supporter', 'Variable Discard Supporter', {
                type: 'move-cards',
                source: { type: 'multi-choice', chooser: 'opponent', player: 'opponent', location: 'hand', count: { type: 'player-context-resolved', source: 'hand-size', playerContext: 'opponent' }},
                destination: toDiscard,
            }),
            // Silver: choose a Supporter from the opponent's hand and shuffle it into their deck
            'supporter-return': card('supporter-return', 'Supporter Return', {
                type: 'move-cards', source: { type: 'single-choice', chooser: 'self', player: 'opponent', location: 'hand', criteria: { cardType: 'supporter' }}, destination: { location: 'deck', placement: 'shuffle' },
            }),
            'research-supporter': {
                templateId: 'research-supporter',
                name: 'Research Supporter',
                effects: [{ type: 'draw', amount: { type: 'constant', value: 2 }}],
            },
        },
        items: {
            // Shiftry: discard a random card from the opponent's hand
            'random-hand-discard': card('random-hand-discard', 'Random Hand Discard', {
                type: 'move-cards', source: { type: 'random', player: 'opponent', location: 'hand', count: 1 }, destination: toDiscard,
            }),
            // Mega Absol ex: choose a Supporter from the opponent's hand and discard it
            'supporter-discard': card('supporter-discard', 'Supporter Discard', {
                type: 'move-cards', source: { type: 'single-choice', chooser: 'self', player: 'opponent', location: 'hand', criteria: { cardType: 'supporter' }}, destination: toDiscard,
            }),
            'basic-item': {
                templateId: 'basic-item',
                name: 'Basic Item',
                effects: [{ type: 'hp', operation: 'heal', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'active' }}],
            },
        },
    });

    const script = (playResponse: ScriptedResponse, selected: string[] | undefined, customizers: Parameters<typeof StateBuilder.combine>) => runTestGame({
        actions: [
            playResponse,
            ...(selected ? [ new SelectCardResponseMessage(selected) ] : []),
        ],
        customRepository: testRepository,
        stateCustomizer: StateBuilder.combine(StateBuilder.withCreatures(0, 'basic-creature'), ...customizers),
    });
    const play = (templateId: string, type: 'supporter' | 'item', selected: string[] | undefined, ...customizers: Parameters<typeof StateBuilder.combine>) => script(new PlayCardResponseMessage(templateId, type), selected, customizers);
    const playRefused = (templateId: string, type: 'supporter' | 'item', ...customizers: Parameters<typeof StateBuilder.combine>) => script(expectRejected(new PlayCardResponseMessage(templateId, type), 'Supporter effects cannot be applied'), undefined, customizers);

    it('discards the cards you choose from your hand', () => {
        const { state, getExecutedCount } = play('discard-supporter', 'supporter', [ 'basic-creature', 'high-hp-creature' ],
            StateBuilder.withHand(0, [ supporter('discard-supporter'), basicCreature, highHpCreature, basicItem, researchSupporter ]),
        );

        expect(getExecutedCount()).to.equal(2, 'Should have played the supporter and chosen the cards');
        expect(state.hand[0].map(handCard => handCard.templateId)).to.deep.equal([ 'basic-item', 'research-supporter' ]);
        expect(state.discard[0].map(discarded => discarded.templateId).sort()).to.deep.equal([ 'basic-creature', 'discard-supporter', 'high-hp-creature' ]);
    });

    it('lets the opponent choose which of their cards to discard', () => {
        const { state } = play('opponent-discard-supporter', 'supporter', [ 'basic-creature', 'high-hp-creature', 'basic-item' ],
            StateBuilder.withHand(0, [ supporter('opponent-discard-supporter') ]),
            StateBuilder.withHand(1, [ basicCreature, highHpCreature, basicItem, researchSupporter, basicItem ]),
        );

        const pending = state.turnState.pendingSelection;
        expect(pending).to.be.undefined;
        expect(state.hand[1].map(handCard => handCard.templateId)).to.deep.equal([ 'research-supporter', 'basic-item' ]);
    });

    it('asks the opponent, not you, to choose', () => {
        const { state } = play('opponent-discard-supporter', 'supporter', undefined,
            StateBuilder.withHand(0, [ supporter('opponent-discard-supporter') ]),
            StateBuilder.withHand(1, [ basicCreature, highHpCreature, basicItem, researchSupporter ]),
        );

        const pending = state.turnState.pendingSelection;
        expect(pending && isPendingCardSelection(pending) && pending.playerId).to.equal(1);
    });

    it('discards a number of cards a value gives (the opponent\'s hand size)', () => {
        const { state } = play('variable-discard-supporter', 'supporter', undefined,
            StateBuilder.withHand(0, [ supporter('variable-discard-supporter') ]),
            StateBuilder.withHand(1, [ basicCreature, highHpCreature, basicItem ]),
        );

        expect(state.hand[1].length).to.equal(0, 'All 3 cards must be discarded, so there is nothing to choose');
        expect(state.discard[1].length).to.equal(3);
    });

    it('discards a random card from each player\'s hand', () => {
        const { state } = play('both-discard-supporter', 'supporter', undefined,
            StateBuilder.withHand(0, [ supporter('both-discard-supporter'), basicCreature, highHpCreature ]),
            StateBuilder.withHand(1, [ basicItem, researchSupporter ]),
            StateBuilder.withMockedRandomSelections([ 1, 0 ]),
        );

        expect(state.hand[0].map(handCard => handCard.templateId)).to.deep.equal([ 'basic-creature' ]);
        expect(state.hand[1].map(handCard => handCard.templateId)).to.deep.equal([ 'research-supporter' ]);
    });

    it('shuffles the chosen cards into the deck', () => {
        const { state } = play('shuffle-discard-supporter', 'supporter', [ 'basic-creature', 'high-hp-creature' ],
            StateBuilder.withHand(0, [ supporter('shuffle-discard-supporter'), basicCreature, highHpCreature, basicItem ]),
            StateBuilder.withDeck(0, [ researchSupporter ]),
        );

        expect(state.hand[0].map(handCard => handCard.templateId)).to.deep.equal([ 'basic-item' ]);
        expect(state.deck[0].length).to.equal(3, '1 card already there and 2 shuffled in');
    });

    it('can\'t be played when the opponent has fewer cards than must be discarded', () => {
        const { state, getExecutedCount } = playRefused('opponent-discard-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('opponent-discard-supporter') ]),
            StateBuilder.withHand(1, [ basicCreature, highHpCreature ]),
        );

        expect(getExecutedCount()).to.equal(0);
        expect(state.hand[1].length).to.equal(2);
    });

    it('can\'t be played with no other cards in hand', () => {
        const { state, getExecutedCount } = playRefused('discard-supporter', 'supporter',
            StateBuilder.withHand(0, [ supporter('discard-supporter') ]),
        );

        expect(getExecutedCount()).to.equal(0, 'The supporter itself is not a card to discard');
        expect(state.hand[0].length).to.equal(1);
    });

    describe('from the opponent\'s hand', () => {
        it('discards a random card whatever the size of their hand', () => {
            const { state } = play('random-hand-discard', 'item', undefined,
                StateBuilder.withHand(0, [{ templateId: 'random-hand-discard', type: 'item' }]),
                StateBuilder.withHand(1, [ basicCreature, highHpCreature, basicItem ]),
                StateBuilder.withMockedRandomSelections([ 2 ]),
            );

            expect(state.hand[1].map(handCard => handCard.templateId)).to.deep.equal([ 'basic-creature', 'high-hp-creature' ]);
            expect(state.discard[1].map(discarded => discarded.templateId)).to.deep.equal([ 'basic-item' ]);
        });

        it('offers you only the opponent\'s supporters and shuffles the chosen one into their deck', () => {
            const { state } = play('supporter-return', 'supporter', [ 'research-supporter' ],
                StateBuilder.withHand(0, [ supporter('supporter-return') ]),
                StateBuilder.withHand(1, [ basicCreature, researchSupporter, basicItem, supporter('discard-supporter') ]),
                StateBuilder.withDeck(1, []),
            );

            expect(state.hand[1].map(handCard => handCard.templateId)).to.deep.equal([ 'basic-creature', 'basic-item', 'discard-supporter' ]);
            expect(state.deck[1].map(deckCard => deckCard.templateId)).to.deep.equal([ 'research-supporter' ]);
        });

        it('discards the supporter you choose', () => {
            const { state } = play('supporter-discard', 'item', [ 'discard-supporter' ],
                StateBuilder.withHand(0, [{ templateId: 'supporter-discard', type: 'item' }]),
                StateBuilder.withHand(1, [ researchSupporter, basicItem, supporter('discard-supporter') ]),
            );

            expect(state.hand[1].map(handCard => handCard.templateId)).to.deep.equal([ 'research-supporter', 'basic-item' ]);
            expect(state.discard[1].map(discarded => discarded.templateId)).to.deep.equal([ 'discard-supporter' ]);
        });

        it('is decided for you when the opponent has a single supporter', () => {
            const { state } = play('supporter-discard', 'item', undefined,
                StateBuilder.withHand(0, [{ templateId: 'supporter-discard', type: 'item' }]),
                StateBuilder.withHand(1, [ researchSupporter, basicItem ]),
            );

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.discard[1].map(discarded => discarded.templateId)).to.deep.equal([ 'research-supporter' ]);
        });
    });
});
