import { expect } from 'chai';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository } from './mock-repository.js';

/*
 * A trainer cannot be played when it is known it will have no effect.
 */
describe('Trainers known to have no effect', () => {
    const testRepository = new MockCardRepository({
        creatures: {
            'small-water-creature': {
                templateId: 'small-water-creature',
                name: 'Small Water Creature',
                maxHp: 50,
                type: 'water',
                weakness: 'lightning',
                retreatCost: 1,
                attacks: [{ name: 'Splash', damage: 10, energyRequirements: [{ type: 'water', amount: 1 }] }],
            },
            'water-evolution': {
                templateId: 'water-evolution',
                name: 'Water Evolution',
                maxHp: 100,
                type: 'water',
                weakness: 'lightning',
                retreatCost: 2,
                previousStageName: 'Small Water Creature',
                attacks: [{ name: 'Wave', damage: 50, energyRequirements: [{ type: 'water', amount: 2 }] }],
            },
            'fire-evolution-of-water': {
                templateId: 'fire-evolution-of-water',
                name: 'Fire Evolution Of Water',
                maxHp: 100,
                type: 'fire',
                weakness: 'water',
                retreatCost: 2,
                previousStageName: 'Small Water Creature',
                attacks: [{ name: 'Steam', damage: 50, energyRequirements: [{ type: 'fire', amount: 2 }] }],
            },
            'partner-creature': {
                templateId: 'partner-creature',
                name: 'Partner Creature',
                maxHp: 120,
                type: 'darkness',
                weakness: 'grass',
                retreatCost: 2,
                attacks: [{ name: 'Bite', damage: 30, energyRequirements: [{ type: 'darkness', amount: 1 }] }],
            },
        },
        items: {
            // Switches out the opponent's active only if it is a basic
            'basic-repel-item': {
                templateId: 'basic-repel-item',
                name: 'Basic Repel Item',
                effects: [{
                    type: 'switch',
                    target: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', position: 'active', fieldCriteria: { cardCriteria: { stage: 0 }}}},
                    switchWith: { type: 'single-choice', chooser: 'opponent', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
                }],
            },
        },
        supporters: {
            'mega-ex-search-supporter': {
                templateId: 'mega-ex-search-supporter',
                name: 'Mega Ex Search Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'self', location: 'deck', criteria: { attributes: { mega: true, ex: true }}, count: 1 },
                    destination: { location: 'hand' },
                }],
            },
            'partner-energy-discard-supporter': {
                templateId: 'partner-energy-discard-supporter',
                name: 'Partner Energy Discard Supporter',
                effects: [{
                    type: 'conditional-delegation',
                    condition: { type: 'count', countType: 'field', criteria: { player: 'self', location: 'field', fieldCriteria: { cardCriteria: { names: [ 'Partner Creature' ] }}}},
                    trueEffects: [{
                        type: 'energy-discard',
                        energySource: { type: 'random', source: { location: 'field', fieldTarget: { type: 'fixed', player: 'opponent', position: 'active' }}, count: 2 },
                    }],
                    falseEffects: [],
                }],
            },
            'coin-flip-draw-supporter': {
                templateId: 'coin-flip-draw-supporter',
                name: 'Coin Flip Draw Supporter',
                effects: [{
                    type: 'conditional-delegation',
                    condition: { type: 'coin-flip', headsValue: 1, tailsValue: 0 },
                    trueEffects: [{ type: 'draw', amount: { type: 'constant', value: 1 }}],
                    falseEffects: [],
                }],
            },
            'opponent-energy-discard-supporter': {
                templateId: 'opponent-energy-discard-supporter',
                name: 'Opponent Energy Discard Supporter',
                effects: [{
                    type: 'energy-discard',
                    energySource: { type: 'random', source: { location: 'field', fieldTarget: { type: 'fixed', player: 'opponent', position: 'active' }}, count: 2 },
                }],
            },
            'water-energy-attach-supporter': {
                templateId: 'water-energy-attach-supporter',
                name: 'Water Energy Attach Supporter',
                effects: [{
                    type: 'energy-attach',
                    energyType: 'water',
                    amount: { type: 'constant', value: 1 },
                    target: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', fieldCriteria: { cardCriteria: { isType: 'water' }}}},
                }],
            },
            'water-pull-evolution-supporter': {
                templateId: 'water-pull-evolution-supporter',
                name: 'Water Pull Evolution Supporter',
                effects: [{
                    type: 'pull-evolution',
                    target: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', fieldCriteria: { cardCriteria: { isType: 'water', maxHp: { max: 50 }}}}},
                    evolutionCriteria: { isType: 'water' },
                    skipRestrictions: true,
                }],
            },
        },
    });

    describe('switch whose switched-out target has criteria', () => {
        it('cannot be played when the opponent\'s active does not match', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('basic-repel-item', 'item'), 'Item effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'evolution-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'basic-repel-item', type: 'item' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the item against a stage 1 active');
            expect(state.hand[0].length).to.equal(1, 'Item should stay in hand');
            expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('evolution-creature', 'Opponent active should be unchanged');
        });

        it('switches out the opponent\'s active when it matches', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('basic-repel-item', 'item') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'evolution-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'basic-repel-item', type: 'item' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the item against a basic active');
            expect(state.hand[0].length).to.equal(0, 'Item should be used');
            expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('evolution-creature', 'Opponent benched creature should be active');
            expect(getCurrentTemplateId(state.field.creatures[1][1])).to.equal('basic-creature', 'Opponent basic should be benched');
        });
    });

    describe('moving cards from the deck with criteria', () => {
        it('cannot be played when the own deck is empty', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('mega-ex-search-supporter', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'mega-ex-search-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, []),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the supporter with an empty deck');
            expect(state.hand[0].length).to.equal(1, 'Supporter should stay in hand');
        });

        it('can be played and finds nothing when no deck card matches, since the deck is hidden', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('mega-ex-search-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'mega-ex-search-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [{ templateId: 'ex-creature', type: 'creature' }, { templateId: 'basic-creature', type: 'creature' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter without knowing the deck');
            expect(state.hand[0].length).to.equal(0, 'Supporter should be used and nothing found');
            expect(state.deck[0].length).to.equal(2, 'Deck should be unchanged');
        });

        it('takes the matching card when the own deck has one', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('mega-ex-search-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'mega-ex-search-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [{ templateId: 'basic-creature', type: 'creature' }, { templateId: 'mega-ex-creature', type: 'creature' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter');
            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'mega-ex-creature' ], 'Mega ex should be in hand');
            expect(state.deck[0].length).to.equal(1, 'Deck should lose the mega ex');
        });
    });

    describe('conditional delegation with a condition known from the field', () => {
        it('cannot be played when the condition is not met and the other branch does nothing', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('partner-energy-discard-supporter', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEnergy('basic-creature-1', { fire: 2 }),
                    StateBuilder.withHand(0, [{ templateId: 'partner-energy-discard-supporter', type: 'supporter' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the supporter without the partner in play');
            expect(state.hand[0].length).to.equal(1, 'Supporter should stay in hand');
            expect(state.energy.attachedEnergyByInstance['basic-creature-1'].fire).to.equal(2, 'Opponent energy should be unchanged');
        });

        it('applies the branch when the condition is met', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('partner-energy-discard-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'partner-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEnergy('basic-creature-1', { fire: 2 }),
                    StateBuilder.withHand(0, [{ templateId: 'partner-energy-discard-supporter', type: 'supporter' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter with the partner in play');
            expect(state.hand[0].length).to.equal(0, 'Supporter should be used');
            expect(state.energy.attachedEnergyByInstance['basic-creature-1'].fire).to.equal(0, 'Opponent energy should be discarded');
        });

        it('can still be played when the condition is left to a coin flip', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('coin-flip-draw-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'coin-flip-draw-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [{ templateId: 'basic-creature', type: 'creature' }]),
                    StateBuilder.withMockedCoinFlips([ false ]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter even though the flip may come up tails');
            expect(state.hand[0].length).to.equal(0, 'Supporter should be used and nothing drawn on tails');
            expect(state.deck[0].length).to.equal(1, 'Nothing should be drawn on tails');
        });
    });

    describe('energy discard', () => {
        it('cannot be played when the target has no energy', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('opponent-energy-discard-supporter', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'opponent-energy-discard-supporter', type: 'supporter' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the supporter against an active without energy');
            expect(state.hand[0].length).to.equal(1, 'Supporter should stay in hand');
        });

        it('discards energy from an evolved target', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('opponent-energy-discard-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEvolution('basic-creature-1', 'evolution-creature'),
                    StateBuilder.withEnergy('basic-creature-1', { fire: 2 }),
                    StateBuilder.withHand(0, [{ templateId: 'opponent-energy-discard-supporter', type: 'supporter' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter against an evolved active with energy');
            expect(state.hand[0].length).to.equal(0, 'Supporter should be used');
            expect(state.energy.attachedEnergyByInstance['basic-creature-1'].fire).to.equal(0, 'Energy should be discarded from the evolved active');
        });
    });

    describe('energy attach', () => {
        it('cannot be played when no creature matches the target', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('water-energy-attach-supporter', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'water-energy-attach-supporter', type: 'supporter' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the supporter without a water creature in play');
            expect(state.hand[0].length).to.equal(1, 'Supporter should stay in hand');
        });

        it('attaches energy to the matching creature', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('water-energy-attach-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'small-water-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'water-energy-attach-supporter', type: 'supporter' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter with a water creature in play');
            expect(state.energy.attachedEnergyByInstance['small-water-creature-0-0'].water).to.equal(1, 'Water creature should get the energy');
        });
    });

    describe('pull evolution with evolution criteria', () => {
        it('cannot be played when no creature matches the target', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('water-pull-evolution-supporter', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'water-pull-evolution-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [{ templateId: 'water-evolution', type: 'creature' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the supporter without a small water creature in play');
            expect(state.hand[0].length).to.equal(1, 'Supporter should stay in hand');
        });

        it('cannot be played when the own deck is empty', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('water-pull-evolution-supporter', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'small-water-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'water-pull-evolution-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, []),
                ),
            });

            expect(getExecutedCount()).to.equal(0, 'Should not play the supporter with an empty deck');
            expect(state.hand[0].length).to.equal(1, 'Supporter should stay in hand');
        });

        it('can be played and evolves nothing when no deck card matches, since the deck is hidden', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('water-pull-evolution-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'small-water-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'water-pull-evolution-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [{ templateId: 'fire-evolution-of-water', type: 'creature' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter without knowing the deck');
            expect(state.hand[0].length).to.equal(0, 'Supporter should be used');
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('small-water-creature', 'Active should not evolve');
            expect(state.deck[0].length).to.equal(1, 'Deck should be unchanged');
        });

        it('evolves the target when the own deck has a matching evolution', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('water-pull-evolution-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'small-water-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'water-pull-evolution-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [{ templateId: 'fire-evolution-of-water', type: 'creature' }, { templateId: 'water-evolution', type: 'creature' }]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should play the supporter');
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('water-evolution', 'Active should evolve into the water evolution');
            expect(state.deck[0].map(card => card.templateId)).to.deep.equal([ 'fire-evolution-of-water' ], 'Only the water evolution should leave the deck');
        });
    });
});
