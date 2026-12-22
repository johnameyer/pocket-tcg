import { expect } from 'chai';
import { HandlerDataBuilder } from '../../helpers/handler-data-builder.js';
import { RemoveFieldCardEffectHandler } from '../../../src/effects/handlers/remove-field-card-effect-handler.js';
import { CardPlayedEffectContext } from '../../../src/effects/effect-context.js';
import { RemoveFieldCardEffect } from '../../../src/repository/effect-types.js';
import { MockCardRepository } from '../../mock-repository.js';
import { FieldTarget } from '../../../src/index.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { GameCard } from '../../../src/controllers/card-types.js';
import { SelectActiveCardResponseMessage } from '../../../src/messages/response/select-active-card-response-message.js';
import { getCurrentTemplateId } from '../../../src/utils/field-card-utils.js';

describe('Remove Field Card Effect', () => {
    describe('canApply', () => {
        const handler = new RemoveFieldCardEffectHandler();
        const mockRepository = new MockCardRepository();

        it('should return true when target creature exists', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'basic-creature', []),
                HandlerDataBuilder.withCreatures(1, 'basic-creature', []),
            );

            const effect: RemoveFieldCardEffect = {
                type: 'remove-field-card',
                target: { type: 'fixed', player: 'opponent', position: 'active' },
                destination: 'hand',
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Remove Field Card', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);

            expect(result).to.be.true;
        });

        it('should return false when target creature does not exist', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'basic-creature', []),
            );

            const effect: RemoveFieldCardEffect = {
                type: 'remove-field-card',
                target: { type: 'fixed', player: 'opponent', position: 'active' },
                destination: 'hand',
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Remove Field Card', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);

            expect(result).to.be.false;
        });

        it('should return false when no target is specified', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'basic-creature', []),
                HandlerDataBuilder.withCreatures(1, 'basic-creature', []),
            );

            const effect: RemoveFieldCardEffect = {
                type: 'remove-field-card',
                target: undefined as unknown as FieldTarget,
                destination: 'hand',
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Remove Field Card', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);

            expect(result).to.be.false;
        });
    });

    describe('getResolutionRequirements', () => {
        const handler = new RemoveFieldCardEffectHandler();

        it('should require target resolution', () => {
            const effect: RemoveFieldCardEffect = {
                type: 'remove-field-card',
                target: { type: 'fixed', player: 'opponent', position: 'active' },
                destination: 'hand',
            };

            const requirements = handler.getResolutionRequirements(effect);

            expect(requirements).to.have.length(1);
            expect(requirements[0].targetProperty).to.equal('target');
            expect(requirements[0].required).to.be.true;
        });
    });

    describe('apply — discard destination', () => {
        const makeDiscardRepository = () => new MockCardRepository({
            items: {
                'remove-field-card-item': {
                    templateId: 'remove-field-card-item',
                    name: 'Remove Field Card Item',
                    effects: [{
                        type: 'remove-field-card',
                        target: { type: 'fixed', player: 'opponent', position: 'active' },
                        destination: 'discard',
                    }],
                },
            },
        });

        it('should discard the opponent active creature', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-item', 'item') ],
                customRepository: makeDiscardRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-item', type: 'item' }]),
                ),
            });

            // Opponent's field should be empty
            expect(state.field.creatures[1]).to.have.length(0);

            // Opponent's discard pile should contain the creature
            expect(state.discard[1]).to.have.length(1);
            expect(state.discard[1][0].type).to.equal('creature');
            expect(state.discard[1][0].templateId).to.equal('basic-creature');
        });

        it('should discard all cards in the evolution stack', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-item', 'item') ],
                customRepository: makeDiscardRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-item', type: 'item' }]),
                    (st) => {
                        // Manually replace the opponent active creature with an evolved stack
                        st.field.creatures[1][0] = {
                            fieldInstanceId: 'basic-creature-1',
                            damageTaken: 0,
                            turnLastPlayed: 0,
                            movedToActiveThisTurn: false,
                            evolutionStack: [
                                { instanceId: 'basic-creature-1', templateId: 'basic-creature' },
                                { instanceId: 'evolution-creature-1', templateId: 'evolution-creature' },
                            ],
                        };
                    },
                ),
            });

            // Both cards in the stack should appear in the discard pile
            expect(state.discard[1]).to.have.length(2);
            const discardedIds = state.discard[1].map(c => c.templateId).sort();
            expect(discardedIds).to.deep.equal([ 'basic-creature', 'evolution-creature' ].sort());
        });

        it('should remove all energy from the discarded creature', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-item', 'item') ],
                customRepository: makeDiscardRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-item', type: 'item' }]),
                    StateBuilder.withEnergy('basic-creature-1', { fire: 2 }),
                ),
            });

            // Opponent's field should be empty
            expect(state.field.creatures[1]).to.have.length(0);

            // No energy should remain for that field instance
            const remaining = state.energy.attachedEnergyByInstance['basic-creature-1'];
            const totalEnergy = remaining
                ? Object.values(remaining).reduce((sum: number, n) => sum + (n as number), 0)
                : 0;
            expect(totalEnergy).to.equal(0);
        });

        it('should discard and detach any attached tool', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-item', 'item') ],
                customRepository: makeDiscardRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-item', type: 'item' }]),
                    StateBuilder.withTool('basic-creature-1', 'test-tool'),
                ),
            });

            // No tool should remain attached to the field instance
            expect(state.tools.attachedTools['basic-creature-1']).to.be.undefined;

            // The tool should appear in the opponent's discard pile
            const discardedTools = state.discard[1].filter(c => c.type === 'tool');
            expect(discardedTools).to.have.length(1);
            expect(discardedTools[0].templateId).to.equal('test-tool');
        });
    });

    describe('apply — hand destination', () => {
        const makeHandRepository = () => new MockCardRepository({
            items: {
                'remove-field-card-to-hand': {
                    templateId: 'remove-field-card-to-hand',
                    name: 'Remove To Hand',
                    effects: [{
                        type: 'remove-field-card',
                        target: { type: 'fixed', player: 'opponent', position: 'active' },
                        destination: 'hand',
                    }],
                },
            },
        });

        it('should return the opponent active creature to their hand', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-to-hand', 'item') ],
                customRepository: makeHandRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-to-hand', type: 'item' }]),
                ),
            });

            expect(state.field.creatures[1]).to.have.length(0);
            const handCreatures = state.hand[1].filter((c: GameCard) => c.type === 'creature');
            expect(handCreatures).to.have.length(1);
            expect(handCreatures[0].templateId).to.equal('basic-creature');
        });

        it('should return all cards in the evolution stack to hand', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-to-hand', 'item') ],
                customRepository: makeHandRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-to-hand', type: 'item' }]),
                    (st) => {
                        st.field.creatures[1][0] = {
                            fieldInstanceId: 'basic-creature-1',
                            damageTaken: 0,
                            turnLastPlayed: 0,
                            movedToActiveThisTurn: false,
                            evolutionStack: [
                                { instanceId: 'basic-creature-1', templateId: 'basic-creature' },
                                { instanceId: 'evolution-creature-1', templateId: 'evolution-creature' },
                            ],
                        };
                    },
                ),
            });

            const handCreatures = state.hand[1].filter((c: GameCard) => c.type === 'creature');
            expect(handCreatures).to.have.length(2);
            const ids = handCreatures.map(c => c.templateId).sort();
            expect(ids).to.deep.equal([ 'basic-creature', 'evolution-creature' ].sort());
        });
    });

    describe('apply — deck destination', () => {
        const makeDeckRepository = () => new MockCardRepository({
            items: {
                'remove-field-card-to-deck': {
                    templateId: 'remove-field-card-to-deck',
                    name: 'Remove To Deck',
                    effects: [{
                        type: 'remove-field-card',
                        target: { type: 'fixed', player: 'opponent', position: 'active' },
                        destination: 'deck',
                    }],
                },
            },
        });

        it('should shuffle the opponent active creature into their deck', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('remove-field-card-to-deck', 'item') ],
                customRepository: makeDeckRepository(),
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'remove-field-card-to-deck', type: 'item' }]),
                ),
            });

            expect(state.field.creatures[1]).to.have.length(0);
            const deckCreatures = state.deck[1].filter(c => c.type === 'creature');
            expect(deckCreatures).to.have.length(1);
            expect(deckCreatures[0].templateId).to.equal('basic-creature');
        });
    });
});

describe('A player left with no creatures', () => {
    const repository = new MockCardRepository({
        supporters: {
            recall: {
                templateId: 'recall',
                name: 'Recall',
                effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'self', position: 'active' }, destination: 'hand' }],
            },
        },
    });

    it('loses straight away rather than being asked for another action', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('recall', 'supporter') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [{ templateId: 'recall', type: 'supporter' }]),
            ),
        });

        expect(state.completed).to.equal(true);
    });
});

describe('Promoting after the Active is removed with two Benched creatures', () => {
    const repository = new MockCardRepository({
        supporters: {
            recall: {
                templateId: 'recall',
                name: 'Recall',
                effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'self', position: 'active' }, destination: 'hand' }],
            },
            'shuffle-recall': {
                templateId: 'shuffle-recall',
                name: 'Shuffle Recall',
                effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'self', position: 'active' }, destination: 'deck' }],
            },
        },
        items: {
            'discard-opponent-active': {
                templateId: 'discard-opponent-active',
                name: 'Discard Opponent Active',
                effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'opponent', position: 'active' }, destination: 'discard' }],
            },
            'discard-opponent-field': {
                templateId: 'discard-opponent-field',
                name: 'Discard Opponent Field',
                effects: [{ type: 'remove-field-card', target: { type: 'all-matching', criteria: { player: 'opponent', location: 'field' }}, destination: 'discard' }],
            },
        },
    });

    const ownActiveRemoved = (supporter: string) => StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature', [ 'high-hp-creature', 'tank-creature' ]),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withEnergy('basic-creature-0', { fire: 2 }),
        StateBuilder.withEnergy('high-hp-creature-0-0', { fighting: 1 }),
        StateBuilder.withTool('basic-creature-0', 'test-tool'),
        StateBuilder.withHand(0, [{ templateId: supporter, type: 'supporter' }]),
    );

    const removeOwnActive = (supporter: string) => runTestGame({
        actions: [ new PlayCardResponseMessage(supporter, 'supporter') ],
        customRepository: repository,
        stateCustomizer: ownActiveRemoved(supporter),
    }).state;

    type GameState = ReturnType<typeof removeOwnActive>;

    const promote = (state: GameState, benchIndex: number, player: number) => runTestGame({
        actions: [ new SelectActiveCardResponseMessage(benchIndex) ],
        resumeFrom: state,
        customRepository: repository,
        playerPosition: player,
    }).state;

    const fieldIds = (state: GameState, player: number) => state.field.creatures[player].map(getCurrentTemplateId);
    const discardIds = (state: GameState, player: number) => state.discard[player].map(card => card.templateId).sort();

    it('promotes the first Benched creature and keeps the second benched', () => {
        const state = promote(removeOwnActive('recall'), 0, 0);

        expect(fieldIds(state, 0)).to.deep.equal([ 'high-hp-creature', 'tank-creature' ]);
        expect(state.hand[0].map(card => card.templateId)).to.include('basic-creature');
    });

    it('promotes the second Benched creature and keeps the first benched', () => {
        const state = promote(removeOwnActive('recall'), 1, 0);

        expect(fieldIds(state, 0)).to.deep.equal([ 'tank-creature', 'high-hp-creature' ]);
        expect(state.hand[0].map(card => card.templateId)).to.include('basic-creature');
    });

    it('discards only the supporter and the removed creature\'s tool, keeping the Bench\'s energy', () => {
        const state = promote(removeOwnActive('recall'), 0, 0);

        expect(discardIds(state, 0)).to.deep.equal([ 'recall', 'test-tool' ]);
        expect(state.tools.attachedTools['basic-creature-0']).to.be.undefined;
        expect(state.energy.attachedEnergyByInstance['basic-creature-0']?.fire ?? 0).to.equal(0);
        expect(state.energy.attachedEnergyByInstance['high-hp-creature-0-0'].fighting).to.equal(1);
    });

    it('shuffles the removed creature into the deck once a Benched creature is promoted', () => {
        const removed = removeOwnActive('shuffle-recall');
        const deckSize = removed.deck[0].length;
        const state = promote(removed, 1, 0);

        expect(fieldIds(state, 0)).to.deep.equal([ 'tank-creature', 'high-hp-creature' ]);
        expect(state.deck[0]).to.have.length(deckSize + 1);
        expect(state.deck[0].map(card => card.templateId)).to.include('basic-creature');
        expect(discardIds(state, 0)).to.deep.equal([ 'shuffle-recall', 'test-tool' ]);
    });

    it('ignores a promotion while the Active is still in play', () => {
        const { state } = runTestGame({
            actions: [ expectRejected(new SelectActiveCardResponseMessage(0), 'Not allowed to respond') ],
            customRepository: repository,
            stateCustomizer: ownActiveRemoved('recall'),
        });

        expect(fieldIds(state, 0)).to.deep.equal([ 'basic-creature', 'high-hp-creature', 'tank-creature' ]);
        expect(state.discard[0]).to.have.length(0);
    });

    describe('of the opponent', () => {
        const opponentActiveRemoved = StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature', 'tank-creature' ]),
            StateBuilder.withEnergy('high-hp-creature-1-0', { fighting: 1 }),
            StateBuilder.withHand(0, [{ templateId: 'discard-opponent-active', type: 'item' }]),
        );

        it('lets the opponent promote without losing a Benched creature', () => {
            const removed = runTestGame({
                actions: [ new PlayCardResponseMessage('discard-opponent-active', 'item') ],
                customRepository: repository,
                stateCustomizer: opponentActiveRemoved,
            }).state;
            const state = promote(removed, 1, 1);

            expect(fieldIds(state, 1)).to.deep.equal([ 'tank-creature', 'high-hp-creature' ]);
            expect(discardIds(state, 1)).to.deep.equal([ 'basic-creature' ]);
            expect(state.energy.attachedEnergyByInstance['high-hp-creature-1-0'].fighting).to.equal(1);
            expect(state.turn).to.equal(0, 'the turn continues after the opponent promotes');
        });

        it('defeats the opponent when their whole field is removed at once', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('discard-opponent-field', 'item') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    opponentActiveRemoved,
                    StateBuilder.withHand(0, [{ templateId: 'discard-opponent-field', type: 'item' }]),
                ),
            });

            expect(state.field.creatures[1]).to.have.length(0);
            expect(discardIds(state, 1)).to.deep.equal([ 'basic-creature', 'high-hp-creature', 'tank-creature' ]);
            expect(state.completed).to.equal(true);
        });
    });
});
