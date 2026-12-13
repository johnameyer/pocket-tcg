import { expect } from 'chai';
import { StateBuilder } from '../../helpers/state-builder.js';
import { runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';
import { AttackResponseMessage } from '../../../src/messages/response/attack-response-message.js';

const testRepository = new MockCardRepository({
    creatures: {
        'basic-creature': {
            templateId: 'basic-creature',
            name: 'Basic Creature',
            maxHp: 70,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [] }],
        },
        'bench-puller': {
            templateId: 'bench-puller',
            name: 'Bench Puller',
            maxHp: 80,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [
                {
                    name: 'Call for Family',
                    damage: 0,
                    energyRequirements: [],
                    effects: [
                        { type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', name: [ 'Bench Puller' ] }, count: 1 }},
                    ],
                },
            ],
        },
        'multi-bench-puller': {
            templateId: 'multi-bench-puller',
            name: 'Multi Bench Puller',
            maxHp: 80,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [
                {
                    name: 'Cocoon Collector',
                    damage: 0,
                    energyRequirements: [],
                    effects: [
                        { type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', name: [ 'Multi Bench Puller', 'Bench Puller' ] }, count: 3 }},
                    ],
                },
            ],
        },
        'basic-puller': {
            templateId: 'basic-puller',
            name: 'Basic Puller',
            maxHp: 70,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [
                {
                    name: 'Cheerful Singing',
                    damage: 0,
                    energyRequirements: [],
                    effects: [
                        { type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', stage: 0 }, count: 1 }},
                    ],
                },
            ],
        },
        'creature-revival': {
            templateId: 'creature-revival',
            name: 'Creature Revival',
            maxHp: 70,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{
                name: 'Revive Foe',
                damage: 0,
                energyRequirements: [],
                effects: [
                    { type: 'pull-to-bench', source: { type: 'single-choice', chooser: 'self', player: 'opponent', location: 'discard', criteria: { cardType: 'creature', stage: 0 }}},
                ],
            }],
        },
        'hand-dumper': {
            templateId: 'hand-dumper',
            name: 'Hand Dumper',
            maxHp: 70,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{
                name: 'Force Out',
                damage: 0,
                energyRequirements: [],
                effects: [
                    { type: 'pull-to-bench', source: { type: 'fixed', player: 'opponent', location: 'hand', criteria: { cardType: 'creature', stage: 0 }}},
                ],
            }],
        },
        'stage1-caller': {
            templateId: 'stage1-caller',
            name: 'Stage 1 Caller',
            maxHp: 70,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{
                name: 'Call Reinforcement',
                damage: 0,
                energyRequirements: [],
                effects: [
                    { type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', stage: 1 }, count: 1 }},
                ],
            }],
        },
        'stage1-creature': {
            templateId: 'stage1-creature',
            name: 'Stage 1 Creature',
            maxHp: 90,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            previousStageName: 'Basic Creature',
            attacks: [{ name: 'Stomp', damage: 30, energyRequirements: [] }],
        },
    },
});

const c = (templateId: string) => ({ templateId });

describe('Bench From Deck Effect', () => {
    it('should place a matching creature from deck onto the bench', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'bench-puller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('bench-puller'), c('bench-puller'), c('basic-creature') ]),
            ),
        });

        expect(state.field.creatures[0].length).to.equal(2, 'One creature should have been benched');
        expect(state.field.creatures[0][1].evolutionStack[0].templateId).to.equal('bench-puller');
    });

    it('should do nothing when no matching creatures exist in deck', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'bench-puller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('basic-creature'), c('basic-creature') ]),
            ),
        });

        expect(state.field.creatures[0].length).to.equal(1, 'No creature should have been benched');
    });

    it('should place up to count creatures from matching pool', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'multi-bench-puller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [
                    c('multi-bench-puller'),
                    c('bench-puller'),
                    c('multi-bench-puller'),
                    c('basic-creature'),
                ]),
            ),
        });

        expect(state.field.creatures[0].length).to.equal(4, 'Should have placed 3 creatures on bench');
    });

    it('should not exceed bench capacity', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'multi-bench-puller', [ 'bench-puller', 'bench-puller', 'bench-puller' ]),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('multi-bench-puller'), c('bench-puller'), c('bench-puller') ]),
            ),
        });

        expect(state.field.creatures[0].length).to.equal(4, 'Bench should not exceed 4 total');
    });

    it('should filter by stage — only place basic creatures', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-puller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('stage1-creature'), c('basic-creature'), c('stage1-creature') ]),
            ),
        });

        expect(state.field.creatures[0].length).to.equal(2, 'One basic creature should have been benched');
        expect(state.field.creatures[0][1].evolutionStack[0].templateId).to.equal('basic-creature');
    });

    it('should remove the placed card from the deck', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'bench-puller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('bench-puller'), c('basic-creature') ]),
            ),
        });

        expect(state.deck[0].length).to.equal(1, 'Deck should shrink by 1');
    });

    it('picks the creature at random through the random controller', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'bench-puller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('bench-puller'), c('bench-puller') ]),
                StateBuilder.withMockedRandomSelections([ 1 ]),
            ),
        });

        expect(state.field.creatures[0][1].evolutionStack[0].instanceId).to.equal('bench-puller-deck-1', 'The second matching card should be placed');
        expect(state.deck[0].map(card => card.instanceId)).to.deep.equal([ 'bench-puller-deck-0' ], 'The other copy should stay in the deck');
    });

    it('puts a basic creature from the opponent\'s discard pile onto their bench', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'creature-revival'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDiscard(1, [ c('stage1-creature'), c('basic-creature') ]),
            ),
        });

        expect(state.field.creatures[1].length).to.equal(2, 'The opponent should gain a benched creature');
        expect(state.field.creatures[1][1].evolutionStack[0].instanceId).to.equal('basic-creature-discard-1', 'Only the basic creature can be placed');
        expect(state.discard[1].map(card => card.templateId)).to.deep.equal([ 'stage1-creature' ], 'The stage 1 creature should stay in the discard pile');
        expect(state.field.creatures[0].length).to.equal(1, 'Own bench should be unchanged');
    });

    it('places onto the opponent\'s bench even when your own bench is full', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'creature-revival', [ 'basic-creature', 'basic-creature', 'basic-creature' ]),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDiscard(1, [ c('basic-creature') ]),
            ),
        });

        expect(state.field.creatures[1].length).to.equal(2, 'Room on the opponent\'s bench is what matters');
    });

    it('puts every basic creature in the opponent\'s hand onto their bench', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'hand-dumper'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(1, [ c('basic-creature'), c('stage1-creature'), { templateId: 'basic-item', type: 'item' }, c('bench-puller') ]),
            ),
        });

        expect(state.field.creatures[1].map(creature => creature.evolutionStack[0].templateId)).to.deep.equal(
            [ 'basic-creature', 'basic-creature', 'bench-puller' ],
            'Both basic creatures should be benched',
        );
        expect(state.hand[1].map(card => card.templateId)).to.deep.equal([ 'stage1-creature', 'basic-item' ], 'Other cards should stay in hand');
    });

    it('stops when the bench fills up', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'hand-dumper'),
                StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                StateBuilder.withHand(1, [ c('basic-creature'), c('bench-puller') ]),
            ),
        });

        expect(state.field.creatures[1].length).to.equal(4, 'Only one creature fits');
        expect(state.hand[1].map(card => card.templateId)).to.deep.equal([ 'bench-puller' ], 'The creature that did not fit should stay in hand');
    });

    it('can put a stage 1 creature onto the bench', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'stage1-caller'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withDeck(0, [ c('basic-creature'), c('stage1-creature') ]),
            ),
        });

        expect(state.field.creatures[0].map(creature => creature.evolutionStack[0].templateId)).to.deep.equal(
            [ 'stage1-caller', 'stage1-creature' ],
            'The stage 1 creature should be benched',
        );
        expect(state.deck[0].map(card => card.templateId)).to.deep.equal([ 'basic-creature' ], 'The basic creature should stay in the deck');
    });
});
