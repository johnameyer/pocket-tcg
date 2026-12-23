import { expect } from 'chai';
import { UseAbilityResponseMessage } from '../../../src/messages/response/use-ability-response-message.js';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { CreatureData, ItemData } from '../../../src/repository/card-types.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';
import { testCreature } from '../../helpers/card-fixtures.js';

describe('Effects that put cards into a hand', () => {
    const filler = { templateId: 'basic-item', type: 'item' as const };
    const deckCards = [ filler, filler, filler ];
    const handOf = (size: number) => StateBuilder.withHand(0, Array(size).fill(filler));

    type Effects = NonNullable<ItemData['effects']>;
    const draw: Effects = [{ type: 'draw', amount: { type: 'constant', value: 2 }}];
    const searchDeck: Effects = [{
        type: 'move-cards',
        source: { type: 'random', player: 'self', location: 'deck', count: 1 },
        destination: { location: 'hand' },
    }];
    const searchThenShuffle: Effects = [ ...searchDeck, { type: 'shuffle', target: 'self' }];

    const creatureWith = (templateId: string, effects: Effects): CreatureData => testCreature(templateId, {
        ability: { name: 'Gather', trigger: { type: 'manual', unlimited: false }, effects },
    });

    const testRepository = new MockCardRepository({
        creatures: {
            'drawing-creature': creatureWith('drawing-creature', draw),
            'searching-creature': creatureWith('searching-creature', searchDeck),
            'search-and-shuffle-creature': creatureWith('search-and-shuffle-creature', searchThenShuffle),
        },
        items: {
            'drawing-item': { templateId: 'drawing-item', name: 'Drawing Item', effects: draw },
            'searching-item': { templateId: 'searching-item', name: 'Searching Item', effects: searchDeck },
            'search-and-shuffle-item': { templateId: 'search-and-shuffle-item', name: 'Search And Shuffle Item', effects: searchThenShuffle },
        },
    });

    const withAbility = (templateId: string, handSize: number) => StateBuilder.combine(
        StateBuilder.withCreatures(0, templateId),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withDeck(0, deckCards),
        handOf(handSize),
    );

    describe('an ability', () => {
        for (const templateId of [ 'drawing-creature', 'searching-creature' ]) {
            it(`cannot use ${templateId} with a full hand, as it would do nothing`, () => {
                const { state } = runTestGame({
                    actions: [ expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
                    customRepository: testRepository,
                    stateCustomizer: withAbility(templateId, 10),
                });

                expect(state.hand[0]).to.have.length(10);
            });

            it(`can use ${templateId} once there is room`, () => {
                const { state } = runTestGame({
                    actions: [ new UseAbilityResponseMessage(0) ],
                    customRepository: testRepository,
                    stateCustomizer: withAbility(templateId, 9),
                });

                expect(state.hand[0]).to.have.length(10);
            });
        }

        it('can use a search that also shuffles even with a full hand, as the shuffle still does something', () => {
            // The search finds room for nothing, but the effect as a whole is not a no-op
            const { getExecutedCount } = runTestGame({
                actions: [ new UseAbilityResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: withAbility('search-and-shuffle-creature', 10),
            });

            expect(getExecutedCount()).to.equal(1);
        });
    });

    describe('an item', () => {
        it('has left the hand when it is played, so it can be played from a full hand and takes the one place it freed', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('drawing-item', 'item') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withDeck(0, deckCards),
                    StateBuilder.withHand(0, [ ...Array(9).fill(filler), { templateId: 'drawing-item', type: 'item' as const }]),
                ),
            });

            expect(state.hand[0]).to.have.length(10, 'Nine others, and one of the two cards that were to be drawn');
            expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ 'drawing-item' ]);
        });
    });
});
