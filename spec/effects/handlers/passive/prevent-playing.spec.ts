import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { EndTurnResponseMessage } from '../../../../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';
import { constant, whileInPlay, creatureCard, itemCard, passiveItem, supporterCard, toolCard } from '../../../helpers/card-fixtures.js';

describe('Prevent Playing Effect', () => {
    const basicCreature = creatureCard('basic-creature');
    const highHpCreature = creatureCard('high-hp-creature');
    const preventItem = itemCard('prevent-item');
    const normalItem = itemCard('normal-item');
    const supporter = supporterCard('supporter');
    const tool = toolCard('tool');

    // Every prevent-playing item lasts until the end of the opponent's next turn and targets the opponent unless told otherwise
    const preventPlaying = (templateId: string, name: string, cardTypes: Array<'creature' | 'item' | 'supporter' | 'tool'>, target: 'self' | 'opponent' = 'opponent') => passiveItem(templateId, {
        type: 'prevent-playing',
        cardTypes,
        target,
        duration: { type: 'until-end-of-next-turn' },
    }, name);

    const testRepository = new MockCardRepository({
        items: {
            'prevent-item': preventPlaying('prevent-item', 'Prevent Item', [ 'item' ]),
            'prevent-items-supporters': preventPlaying('prevent-items-supporters', 'Prevent Items and Supporters', [ 'item', 'supporter' ]),
            'prevent-creatures': preventPlaying('prevent-creatures', 'Prevent Creatures', [ 'creature' ]),
            'prevent-tools': preventPlaying('prevent-tools', 'Prevent Tools', [ 'tool' ]),
            'prevent-all': preventPlaying('prevent-all', 'Prevent All', [ 'creature', 'item', 'supporter', 'tool' ]),
            'self-prevent-item': preventPlaying('self-prevent-item', 'Self Prevent Item', [ 'supporter' ], 'self'),
            'normal-item': {
                templateId: 'normal-item',
                name: 'Normal Item',
                effects: [{ type: 'draw', amount: constant(1)}],
            },
        },
        supporters: {
            supporter: {
                templateId: 'supporter',
                name: 'Supporter',
                effects: [{ type: 'draw', amount: constant(2)}],
            },
        },
        tools: {
            tool: {
                templateId: 'tool',
                name: 'Tool',
                effects: [{ 
                    type: 'passive',
                    modifier: {
                        type: 'hp-bonus', 
                        amount: constant(10),
                        target: { player: 'self', location: 'field', position: 'active' },
                        duration: whileInPlay,
                    },
                }],
            },
        },
    });

    const preventItemsSupporters = itemCard('prevent-items-supporters');
    const preventCreatures = itemCard('prevent-creatures');
    const preventTools = itemCard('prevent-tools');
    const preventAll = itemCard('prevent-all');
    const selfPreventItem = itemCard('self-prevent-item');

    it('should prevent opponent from playing items (basic operation)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevent-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new PlayCardResponseMessage('normal-item', 'item'), 'Playing this card type is prevented'), // Opponent tries to play item
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventItem ]),
                StateBuilder.withHand(1, [ normalItem ]),
            ),
        });

        // Verify the item is still in opponent's hand
        expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'normal-item')).to.be.true;
    });

    it('should prevent opponent from playing multiple card types', () => {
        // A rejected play forfeits the turn, so each card type is attempted in its own game
        for (const attempt of [ new PlayCardResponseMessage('normal-item', 'item'), new PlayCardResponseMessage('supporter', 'supporter') ]) {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('prevent-items-supporters', 'item'),
                    new EndTurnResponseMessage(),
                    expectRejected(attempt, 'Playing this card type is prevented'), // Opponent tries to play the card (blocked)
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withHand(0, [ preventItemsSupporters ]),
                    StateBuilder.withHand(1, [ normalItem, supporter ]),
                    StateBuilder.withDeck(1, [ basicCreature, basicCreature ]),
                ),
            });

            // Verify cards are still in opponent's hand
            expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'normal-item')).to.be.true;
            expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'supporter')).to.be.true;
        }
    });

    it('should prevent opponent from playing creatures', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevent-creatures', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new PlayCardResponseMessage('basic-creature', 'creature'), 'Playing this card type is prevented'), // Opponent tries to play creature
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventCreatures ]),
                StateBuilder.withHand(1, [ basicCreature ]),
            ),
        });

        // Verify creature is still in opponent's hand
        expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'basic-creature')).to.be.true;
    });

    it('should prevent opponent from playing tools', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevent-tools', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new PlayCardResponseMessage('tool', 'tool', undefined, 0), 'Playing this card type is prevented'), // Opponent tries to play tool
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventTools ]),
                StateBuilder.withHand(1, [ tool ]),
            ),
        });

        // Verify tool is still in opponent's hand
        expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'tool')).to.be.true;
    });

    it('should prevent all card types when specified', () => {
        // A rejected play forfeits the turn, so each card type is attempted in its own game
        const attempts = [
            new PlayCardResponseMessage('basic-creature', 'creature'),
            new PlayCardResponseMessage('normal-item', 'item'),
            new PlayCardResponseMessage('supporter', 'supporter'),
        ];
        for (const attempt of attempts) {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('prevent-all', 'item'),
                    new EndTurnResponseMessage(),
                    expectRejected(attempt, 'Playing this card type is prevented'), // Opponent tries to play the card (blocked)
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withHand(0, [ preventAll ]),
                    StateBuilder.withHand(1, [ basicCreature, normalItem, supporter ]),
                    StateBuilder.withDeck(1, [ basicCreature, basicCreature ]),
                ),
            });

            // Verify all cards are still in opponent's hand
            expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'basic-creature')).to.be.true;
            expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'normal-item')).to.be.true;
            expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'supporter')).to.be.true;
        }
    });

    it('should target self when specified', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('self-prevent-item', 'item'),
                expectRejected(new PlayCardResponseMessage('supporter', 'supporter'), 'Playing this card type is prevented'), // Try to play supporter (blocked)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ selfPreventItem, supporter ]),
                StateBuilder.withDeck(0, [ basicCreature, basicCreature ]),
            ),
        });

        // Verify supporter is still in own hand
        expect(state.hand[0].some((card: { templateId: string }) => card.templateId === 'supporter')).to.be.true;
    });

    // TODO: Cannot test opponent actions with current framework - resumeFrom has known issues
    it('should allow playing cards not in prevented types', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevent-item', 'item'),
                new EndTurnResponseMessage(),
                new PlayCardResponseMessage('supporter', 'supporter'), // Opponent plays supporter (allowed)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventItem ]),
                StateBuilder.withHand(1, [ supporter ]),
                StateBuilder.withDeck(1, [ basicCreature, basicCreature ]),
            ),
        });

        // Verify supporter was played (not in hand anymore)
        expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'supporter')).to.be.false;
    });

    // TODO: Same-turn test but appears to have a bug where effect applies immediately to self instead of opponent
    it('should not prevent playing during same turn', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevent-item', 'item'),
                new PlayCardResponseMessage('normal-item', 'item'), // Same turn play (should work)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventItem, normalItem ]),
                StateBuilder.withDeck(0, [ basicCreature ]),
            ),
        });

        // Verify both items were played (not in hand)
        expect(state.hand[0].some((card: { templateId: string }) => card.templateId === 'prevent-item')).to.be.false;
        expect(state.hand[0].some((card: { templateId: string }) => card.templateId === 'normal-item')).to.be.false;
    });

    it('should stack multiple prevent playing effects', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [
                new PlayCardResponseMessage('prevent-item', 'item'),
                new PlayCardResponseMessage('prevent-item', 'item'),
                new EndTurnResponseMessage(),
                expectRejected(new PlayCardResponseMessage('normal-item', 'item'), 'Playing this card type is prevented'), // Opponent tries to play item (blocked by multiple effects)
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [ preventItem, preventItem ]),
                StateBuilder.withHand(1, [ normalItem ]),
            ),
        });

        // Verify item is still in opponent's hand
        expect(state.hand[1].some((card: { templateId: string }) => card.templateId === 'normal-item')).to.be.true;
    });
});
