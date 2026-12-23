import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../../src/messages/response/attack-response-message.js';
import { SelectCardResponseMessage } from '../../../src/messages/response/select-card-response-message.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';
import { isPendingCardSelection } from '../../../src/effects/pending-selection-types.js';
import { TurnStateController } from '../../../src/controllers/turn-state-controller.js';
import { creatureCard, damageOn, itemCard } from '../../helpers/card-fixtures.js';

describe('Move Cards Effect', () => {
    const creature = creatureCard('basic-creature');
    const item = itemCard('basic-item');
    const thief = itemCard('item-thief');
    const supporter = (templateId: string) => ({ templateId, type: 'supporter' as const });
    const templates = (cards: Array<{ templateId: string }>) => cards.map(card => card.templateId).sort();

    const testRepository = new MockCardRepository({
        creatures: {
            'top-card-attacker': {
                templateId: 'top-card-attacker',
                name: 'Top Card Attacker',
                maxHp: 100,
                type: 'lightning',
                weakness: 'fighting',
                retreatCost: 1,
                attacks: [{
                    name: 'Top Card Check',
                    // 20 more damage if the top card of the deck is an item, then discard it
                    damage: {
                        type: 'addition',
                        values: [
                            { type: 'constant', value: 10 },
                            {
                                type: 'multiplication',
                                base: { type: 'constant', value: 20 },
                                multiplier: { type: 'count', countType: 'card', player: 'self', location: 'deck', window: { from: 'top', n: 1 }, criteria: { cardType: 'item' }},
                            },
                        ],
                    },
                    energyRequirements: [],
                    effects: [{
                        type: 'move-cards',
                        source: { type: 'fixed', player: 'self', location: 'deck', window: { from: 'top', n: 1 }},
                        destination: { location: 'discard' },
                    }],
                }],
            },
            'high-hp-defender': {
                templateId: 'high-hp-defender',
                name: 'High HP Defender',
                maxHp: 200,
                type: 'water',
                weakness: 'grass',
                retreatCost: 1,
                attacks: [{ name: 'Splash', damage: 10, energyRequirements: [] }],
            },
        },
        supporters: {
            'opponent-mill-supporter': {
                templateId: 'opponent-mill-supporter',
                name: 'Opponent Mill Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'fixed', player: 'opponent', location: 'deck', window: { from: 'top', n: 3 }},
                    destination: { location: 'discard' },
                }],
            },
            'self-mill-supporter': {
                templateId: 'self-mill-supporter',
                name: 'Self Mill Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'fixed', player: 'self', location: 'deck', window: { from: 'top', n: 1 }},
                    destination: { location: 'discard' },
                }],
            },
            'bottom-supporter': {
                templateId: 'bottom-supporter',
                name: 'Bottom Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'fixed', player: 'self', location: 'deck', window: { from: 'top', n: 1 }},
                    destination: { location: 'deck', placement: 'bottom' },
                }],
            },
            'choose-from-top-supporter': {
                templateId: 'choose-from-top-supporter',
                name: 'Choose From Top Supporter',
                effects: [
                    {
                        type: 'move-cards',
                        source: { type: 'single-choice', chooser: 'self', player: 'self', location: 'deck', window: { from: 'top', n: 3 }},
                        destination: { location: 'hand' },
                    },
                    { type: 'shuffle', target: 'self' },
                ],
            },
            'hand-disruption-supporter': {
                templateId: 'hand-disruption-supporter',
                name: 'Hand Disruption Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'single-choice', chooser: 'self', player: 'opponent', location: 'hand', criteria: { cardType: 'supporter' }},
                    destination: { location: 'deck', placement: 'shuffle' },
                }],
            },
            'range-discard-supporter': {
                templateId: 'range-discard-supporter',
                name: 'Range Discard Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', min: 1, max: 2 },
                    destination: { location: 'discard' },
                }],
            },
            'shuffle-two-supporter': {
                templateId: 'shuffle-two-supporter',
                name: 'Shuffle Two Supporter',
                effects: [
                    {
                        type: 'move-cards',
                        source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', count: 2 },
                        destination: { location: 'deck', placement: 'shuffle' },
                    },
                    { type: 'draw', amount: { type: 'constant', value: 1 }},
                ],
            },
            'creature-swap-supporter': {
                templateId: 'creature-swap-supporter',
                name: 'Creature Swap Supporter',
                // Put 2 random creatures from your deck into your hand, then shuffle a creature from your hand into your deck for each one
                effects: [
                    {
                        type: 'move-cards',
                        source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature' }, count: 2 },
                        destination: { location: 'hand' },
                    },
                    {
                        type: 'move-cards',
                        source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', criteria: { cardType: 'creature' }, count: { type: 'moved-count' }},
                        destination: { location: 'deck', placement: 'shuffle' },
                    },
                ],
            },
            'discard-then-grab-supporter': {
                templateId: 'discard-then-grab-supporter',
                name: 'Discard Then Grab Supporter',
                // Discard 1 or 2 cards from your hand, then put that many random cards from your deck into your hand
                effects: [
                    {
                        type: 'move-cards',
                        source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', min: 1, max: 2 },
                        destination: { location: 'discard' },
                    },
                    {
                        type: 'move-cards',
                        source: { type: 'random', player: 'self', location: 'deck', count: { type: 'moved-count' }},
                        destination: { location: 'hand' },
                    },
                ],
            },
            'deck-grab-supporter': {
                templateId: 'deck-grab-supporter',
                name: 'Deck Grab Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'self', location: 'deck', count: 3 },
                    destination: { location: 'hand' },
                }],
            },
            'hand-swap-supporter': {
                templateId: 'hand-swap-supporter',
                name: 'Hand Swap Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'both', location: 'hand', count: 1 },
                    destination: { location: 'deck', placement: 'shuffle' },
                }],
            },
        },
        items: {
            'top-item-grabber': {
                templateId: 'top-item-grabber',
                name: 'Top Item Grabber',
                effects: [
                    {
                        type: 'move-cards',
                        source: { type: 'fixed', player: 'self', location: 'deck', window: { from: 'top', n: 1 }, criteria: { cardType: 'item' }},
                        destination: { location: 'hand' },
                    },
                    { type: 'draw', amount: { type: 'constant', value: 1 }},
                ],
            },
            'grab-per-moved-item': {
                templateId: 'grab-per-moved-item',
                name: 'Grab Per Moved Item',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'self', location: 'deck', count: { type: 'moved-count' }},
                    destination: { location: 'hand' },
                }],
            },
            'grab-per-moved-then-grab-item': {
                templateId: 'grab-per-moved-then-grab-item',
                name: 'Grab Per Moved Then Grab Item',
                effects: [
                    {
                        type: 'move-cards',
                        source: { type: 'random', player: 'self', location: 'deck', count: { type: 'moved-count' }},
                        destination: { location: 'hand' },
                    },
                    {
                        type: 'move-cards',
                        source: { type: 'random', player: 'self', location: 'deck', count: 1 },
                        destination: { location: 'hand' },
                    },
                ],
            },
            'item-thief': {
                templateId: 'item-thief',
                name: 'Item Thief',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'opponent', location: 'discard', criteria: { cardType: 'item', excludeNames: [ 'Item Thief' ] }, count: 1 },
                    destination: { location: 'hand', player: 'self' },
                }],
            },
        },
    });

    describe('milling', () => {
        it('discards the top cards of the opponent\'s deck into their discard pile', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('opponent-mill-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('opponent-mill-supporter') ]),
                    StateBuilder.withDeck(1, [ creature, item, creature, item, creature ]),
                ),
            });

            expect(state.deck[1].length).to.equal(2, 'Opponent should have 2 cards left in deck');
            expect(state.discard[1].map(card => card.instanceId).sort()).to.deep.equal(
                [ 'basic-creature-deck-2', 'basic-creature-deck-4', 'basic-item-deck-3' ],
                'The top 3 cards (the end of the deck array) should be in the opponent\'s discard pile',
            );
            expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ 'opponent-mill-supporter' ], 'Own discard should only hold the played supporter');
        });

        it('discards what is left when the deck is smaller than the window', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('opponent-mill-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('opponent-mill-supporter') ]),
                    StateBuilder.withDeck(1, [ creature, item ]),
                ),
            });

            expect(state.deck[1].length).to.equal(0, 'Opponent deck should be empty');
            expect(state.discard[1].length).to.equal(2, 'Both cards should be discarded');
        });

        it('discards the top card of your own deck', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('self-mill-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('self-mill-supporter') ]),
                    StateBuilder.withDeck(0, [ creature, item ]),
                ),
            });

            expect(state.deck[0].map(card => card.instanceId)).to.deep.equal([ 'basic-creature-deck-0' ], 'Only the bottom card should remain');
            expect(state.discard[0].map(card => card.instanceId)).to.include('basic-item-deck-1', 'The top card should be discarded');
        });
    });

    it('puts the top card on the bottom of the deck', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('bottom-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('bottom-supporter') ]),
                StateBuilder.withDeck(0, [ creature, creature, item ]),
            ),
        });

        expect(state.deck[0].map(card => card.instanceId)).to.deep.equal(
            [ 'basic-item-deck-2', 'basic-creature-deck-0', 'basic-creature-deck-1' ],
            'The former top card should now be at the bottom',
        );
    });

    it('takes a random item other than itself from the opponent\'s discard pile into your hand', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('item-thief', 'item') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ thief ]),
                StateBuilder.withDiscard(1, [ thief, creature, item, item ]),
                // Of the two eligible items, pick the second
                StateBuilder.withMockedRandomSelections([ 1 ]),
            ),
        });

        expect(state.hand[0].map(card => card.instanceId)).to.deep.equal([ 'basic-item-discard-3' ], 'Should take the second eligible item');
        expect(state.discard[1].map(card => card.templateId)).to.deep.equal([ 'item-thief', 'basic-creature', 'basic-item' ], 'The thief copy and creature should stay in the opponent\'s discard');
    });

    it('can\'t be played when only excluded cards are in the opponent\'s discard pile', () => {
        const { state } = runTestGame({
            actions: [ expectRejected(new PlayCardResponseMessage('item-thief', 'item'), 'Item effects cannot be applied') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ thief ]),
                StateBuilder.withDiscard(1, [ thief, creature ]),
            ),
        });

        expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'item-thief' ], 'Item Thief should stay in hand');
    });

    it('returns a random card from both hands to its owner\'s deck', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('hand-swap-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('hand-swap-supporter'), creature ]),
                StateBuilder.withHand(1, [ item, item ]),
                StateBuilder.withDeck(0, []),
                StateBuilder.withDeck(1, []),
                // The pool is own hand [creature] then opponent's hand [item, item]; pick the opponent's first item
                StateBuilder.withMockedRandomSelections([ 1 ]),
            ),
        });

        expect(state.hand[1].length).to.equal(1, 'Opponent should lose one card');
        expect(state.deck[1].map(card => card.instanceId)).to.deep.equal([ 'basic-item-hand-0' ], 'The card should go to its owner\'s deck');
        expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-creature' ], 'Own hand should keep its creature');
        expect(state.deck[0].length).to.equal(0, 'Own deck should be unchanged');
    });

    it('chooses one of the top 3 cards to put into hand and shuffles the rest back', () => {
        const { state } = runTestGame({
            actions: [
                new PlayCardResponseMessage('choose-from-top-supporter', 'supporter'),
                new SelectCardResponseMessage([ 'basic-item' ]),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('choose-from-top-supporter') ]),
                // Item at the bottom must not be offered; the top 3 are creature, item, creature
                StateBuilder.withDeck(0, [ item, creature, creature, item, creature ]),
            ),
        });

        expect(state.hand[0].map(card => card.instanceId)).to.deep.equal([ 'basic-item-deck-3' ], 'Should take the item from the top 3');
        expect(state.deck[0].length).to.equal(4, 'The other 4 cards should stay in the deck');
    });

    it('offers only the top 3 cards to the chooser', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('choose-from-top-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('choose-from-top-supporter') ]),
                StateBuilder.withDeck(0, [ item, creature, creature, item, creature ]),
            ),
        });

        const pending = state.turnState.pendingSelection;
        expect(pending && isPendingCardSelection(pending)).to.be.true;
        if (pending && isPendingCardSelection(pending)) {
            expect(pending.availableCards.map(card => card.instanceId).sort()).to.deep.equal(
                [ 'basic-creature-deck-2', 'basic-creature-deck-4', 'basic-item-deck-3' ],
                'Should offer exactly the top 3 cards',
            );
        }
    });

    describe('choosing from the opponent\'s hand', () => {
        const setup = StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withHand(0, [ supporter('hand-disruption-supporter') ]),
            StateBuilder.withHand(1, [ supporter('self-mill-supporter'), item, supporter('bottom-supporter') ]),
            StateBuilder.withDeck(1, []),
        );

        it('lets you choose a supporter from the opponent\'s hand and shuffles it into their deck', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('hand-disruption-supporter', 'supporter'),
                    new SelectCardResponseMessage([ 'bottom-supporter' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: setup,
            });

            expect(state.hand[1].map(card => card.templateId)).to.deep.equal([ 'self-mill-supporter', 'basic-item' ], 'The chosen supporter should leave the opponent\'s hand');
            expect(state.deck[1].map(card => card.templateId)).to.deep.equal([ 'bottom-supporter' ], 'It should go to the opponent\'s deck');
            expect(state.hand[0].length).to.equal(0, 'Own hand should only have lost the played supporter');
        });

        it('offers the opponent\'s supporters to you, and only you see them', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('hand-disruption-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: setup,
            });

            const pending = state.turnState.pendingSelection;
            expect(pending && isPendingCardSelection(pending)).to.be.true;
            if (pending && isPendingCardSelection(pending)) {
                expect(pending.playerId).to.equal(0, 'You should be the one choosing');
                expect(pending.availableCards.map(card => card.templateId).sort()).to.deep.equal([ 'bottom-supporter', 'self-mill-supporter' ], 'Should offer only the opponent\'s supporters');
            }

            const turnState = new TurnStateController(state.turnState, {});
            const chooserView = turnState.getFor(0).pendingSelection;
            const opponentView = turnState.getFor(1).pendingSelection;
            expect(chooserView && isPendingCardSelection(chooserView) && chooserView.availableCards.length).to.equal(2, 'The chooser sees the cards on offer');
            expect(opponentView && isPendingCardSelection(opponentView) && opponentView.availableCards.length).to.equal(0, 'The other player does not');
        });
    });

    it('shows the top of the deck only to the chooser', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('choose-from-top-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('choose-from-top-supporter') ]),
                StateBuilder.withDeck(0, [ item, creature, creature, item, creature ]),
            ),
        });

        const opponentView = new TurnStateController(state.turnState, {}).getFor(1).pendingSelection;
        expect(opponentView && isPendingCardSelection(opponentView)).to.be.true;
        if (opponentView && isPendingCardSelection(opponentView)) {
            expect(opponentView.availableCards).to.deep.equal([], 'The opponent should not see the top cards');
            expect(opponentView.count).to.equal(1, 'The opponent can still see that a card is being chosen');
        }
    });

    describe('choosing a range of cards', () => {
        const run = (selected: string[] | undefined, rejectedReason: string | undefined = undefined) => runTestGame({
            actions: [
                new PlayCardResponseMessage('range-discard-supporter', 'supporter'),
                ...(selected ? [ rejectedReason ? expectRejected(new SelectCardResponseMessage(selected), rejectedReason) : new SelectCardResponseMessage(selected) ] : []),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('range-discard-supporter'), creature, item, item ]),
            ),
        });

        it('asks for between the minimum and maximum', () => {
            const { state } = run(undefined);

            const pending = state.turnState.pendingSelection;
            expect(pending && isPendingCardSelection(pending)).to.be.true;
            if (pending && isPendingCardSelection(pending)) {
                expect(pending.minCount).to.equal(1);
                expect(pending.maxCount).to.equal(2);
            }
        });

        it('accepts any number in the range', () => {
            const { state } = run([ 'basic-item', 'basic-creature' ]);

            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-item' ], 'The two chosen cards should be discarded');
            expect(state.discard[0].length).to.equal(3, 'The supporter and both chosen cards should be in the discard pile');
        });

        it('replaces fewer than the minimum with the default number of cards', () => {
            const { state } = run([], 'Invalid card selection');

            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-item' ], 'The first two offered cards should be discarded instead');
            expect(state.turnState.pendingSelection).to.be.undefined;
        });

        it('replaces more than the maximum with the default number of cards', () => {
            const { state } = run([ 'basic-item', 'basic-item', 'basic-creature' ], 'Invalid card selection');

            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-item' ], 'The first two offered cards should be discarded instead');
            expect(state.turnState.pendingSelection).to.be.undefined;
        });
    });

    it('still applies the effects after one that finds nothing to move', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('top-item-grabber', 'item') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ itemCard('top-item-grabber') ]),
                // The top card is a creature, so nothing matches; the draw still happens
                StateBuilder.withDeck(0, [ item, creature ]),
            ),
        });

        expect(state.hand[0].map(card => card.instanceId)).to.deep.equal([ 'basic-creature-deck-1' ], 'The draw should still happen');
    });

    describe('needing a number of cards from your hand', () => {
        const run = (hand: Array<{ templateId: string; type: 'creature' | 'item' }>, selected: string[] | undefined, playRejectedReason: string | undefined = undefined) => runTestGame({
            actions: [
                playRejectedReason ? expectRejected(new PlayCardResponseMessage('shuffle-two-supporter', 'supporter'), playRejectedReason) : new PlayCardResponseMessage('shuffle-two-supporter', 'supporter'),
                ...(selected ? [ new SelectCardResponseMessage(selected) ] : []),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('shuffle-two-supporter'), ...hand ]),
                StateBuilder.withDeck(0, [ creature ]),
            ),
        });

        it('can\'t be played without that many other cards in hand', () => {
            // The supporter is refused, so there is no choice to answer
            const { state, getExecutedCount } = run([ item ], undefined, 'Supporter effects cannot be applied');

            expect(getExecutedCount()).to.equal(0, 'The supporter should not be played');
            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'shuffle-two-supporter', 'basic-item' ], 'The supporter itself does not count');
        });

        it('can be played with that many other cards in hand', () => {
            const { state, getExecutedCount } = run([ item, creature, item ], [ 'basic-item', 'basic-creature' ]);

            expect(getExecutedCount()).to.equal(2, 'The supporter and the choice should both be accepted');
            expect(state.hand[0].length).to.equal(2, 'Two cards shuffled away and one drawn');
            expect(state.deck[0].length).to.equal(2, 'Two cards shuffled in and one drawn');
        });
    });

    describe('acting once for each card moved', () => {
        const highHp = creatureCard('high-hp-creature');
        const run = (deck: Array<{ templateId: string; type: 'creature' | 'item' }>, selected: string[] | undefined) => runTestGame({
            actions: [
                new PlayCardResponseMessage('creature-swap-supporter', 'supporter'),
                ...(selected ? [ new SelectCardResponseMessage(selected) ] : []),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ supporter('creature-swap-supporter'), highHp ]),
                StateBuilder.withDeck(0, deck),
            ),
        });

        it('shuffles nothing back when no creatures were put into hand', () => {
            const { state } = run([ item, item ], undefined);

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(templates(state.hand[0])).to.deep.equal([ 'high-hp-creature' ], 'The hand should only have lost the supporter');
            expect(templates(state.deck[0])).to.deep.equal([ 'basic-item', 'basic-item' ], 'The deck should be unchanged');
        });

        it('shuffles one creature back when one was put into hand', () => {
            const { state } = run([ item, creature ], [ 'high-hp-creature' ]);

            expect(templates(state.hand[0])).to.deep.equal([ 'basic-creature' ]);
            expect(templates(state.deck[0])).to.deep.equal([ 'basic-item', 'high-hp-creature' ]);
        });

        it('asks for as many creatures as were put into hand', () => {
            const { state } = run([ creature, item, creature ], undefined);

            const pending = state.turnState.pendingSelection;
            expect(pending && isPendingCardSelection(pending)).to.be.true;
            if (pending && isPendingCardSelection(pending)) {
                expect(pending.minCount).to.equal(2);
                expect(pending.maxCount).to.equal(2);
                expect(templates(pending.availableCards)).to.deep.equal([ 'basic-creature', 'basic-creature', 'high-hp-creature' ]);
            }
        });

        it('shuffles two creatures back when two were put into hand', () => {
            const { state } = run([ creature, item, creature ], [ 'high-hp-creature', 'basic-creature' ]);

            expect(templates(state.hand[0])).to.deep.equal([ 'basic-creature' ]);
            expect(templates(state.deck[0])).to.deep.equal([ 'basic-creature', 'basic-item', 'high-hp-creature' ]);
        });

        it('can be played with no creatures in hand yet', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('creature-swap-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('creature-swap-supporter') ]),
                    StateBuilder.withDeck(0, [ creature ]),
                ),
            });

            expect(templates(state.hand[0])).to.deep.equal([], 'The creature put into hand should be shuffled straight back');
            expect(templates(state.deck[0])).to.deep.equal([ 'basic-creature' ]);
        });

        it('counts the cards moved before a selection once the selection is made', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('discard-then-grab-supporter', 'supporter'),
                    new SelectCardResponseMessage([ 'basic-item', 'basic-item' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('discard-then-grab-supporter'), item, item, highHp ]),
                    StateBuilder.withDeck(0, [ creature, creature, creature ]),
                ),
            });

            expect(templates(state.hand[0])).to.deep.equal([ 'basic-creature', 'basic-creature', 'high-hp-creature' ], 'Two cards drawn for the two discarded');
            expect(state.deck[0].length).to.equal(1);
        });
    });

    describe('counting only the cards moved by the same card', () => {
        const grabPerMoved = itemCard('grab-per-moved-item');

        it('does not count cards moved by a card played earlier', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('creature-swap-supporter', 'supporter'),
                    new SelectCardResponseMessage([ 'high-hp-creature', 'basic-creature' ]),
                    new PlayCardResponseMessage('grab-per-moved-item', 'item'),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('creature-swap-supporter'), creatureCard('high-hp-creature'), grabPerMoved ]),
                    StateBuilder.withDeck(0, [ creature, item, creature ]),
                ),
            });

            expect(getExecutedCount()).to.equal(3, 'Both cards played');
            expect(templates(state.hand[0])).to.deep.equal([ 'basic-creature' ], 'The item put nothing into the hand');
            expect(state.deck[0].length).to.equal(3, 'The item took nothing from the deck');
        });

        it('reads 0 before the card itself has moved any cards', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('deck-grab-supporter', 'supporter'),
                    new PlayCardResponseMessage('grab-per-moved-then-grab-item', 'item'),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter('deck-grab-supporter'), itemCard('grab-per-moved-then-grab-item') ]),
                    StateBuilder.withDeck(0, [ item, item, item, item, item, item ]),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Both cards played');
            expect(state.hand[0].length).to.equal(4, 'Three cards from the supporter and one from the item');
            expect(state.deck[0].length).to.equal(2);
        });
    });

    it('puts no more cards into a hand than it can hold', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('deck-grab-supporter', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                // 8 cards stay in hand once the supporter is played, so only 2 of the 3 fit in a hand of 10
                StateBuilder.withHand(0, [ supporter('deck-grab-supporter'), ...Array(8).fill(item) ]),
                StateBuilder.withDeck(0, [ creature, creature, creature ]),
            ),
        });

        expect(state.hand[0].length).to.equal(10, 'The hand should be full');
        expect(state.deck[0].length).to.equal(1, 'The card that did not fit stays in the deck');
    });

    describe('counting the top of the deck', () => {
        const run = (deck: Array<{ templateId: string; type: 'creature' | 'item' }>) => runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'top-card-attacker'),
                StateBuilder.withCreatures(1, 'high-hp-defender'),
                StateBuilder.withDeck(0, deck),
            ),
        });

        it('does more damage when the top card is an item, then discards it', () => {
            const { state } = run([ creature, item ]);

            expect(damageOn(state, 1)).to.equal(30, 'Should do 10 + 20 for the item on top');
            expect(state.discard[0].map(card => card.instanceId)).to.deep.equal([ 'basic-item-deck-1' ], 'The top card should be discarded');
            expect(state.deck[0].length).to.equal(1, 'One card should be left in the deck');
        });

        it('does base damage when the top card is not an item', () => {
            const { state } = run([ item, creature ]);

            expect(damageOn(state, 1)).to.equal(10, 'Should only do the base 10');
            expect(state.discard[0].map(card => card.instanceId)).to.deep.equal([ 'basic-creature-deck-1' ], 'The top card should be discarded');
        });
    });
});
