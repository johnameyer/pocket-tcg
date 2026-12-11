import { expect } from 'chai';
import { PlayCardResponseMessage } from '../src/messages/response/index.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    items: {
        'status-punisher': {
            templateId: 'status-punisher',
            name: 'Status Punisher',
            effects: [{
                type: 'hp',
                operation: 'damage',
                amount: {
                    type: 'multiplication',
                    base: { type: 'constant', value: 30 },
                    multiplier: {
                        type: 'count',
                        countType: 'field',
                        criteria: { player: 'opponent', location: 'field', fieldCriteria: { hasStatusCondition: [ 'poison' ] }},
                    },
                },
                target: { type: 'fixed', player: 'opponent', position: 'active' },
            }],
        },
    },
});

const play = (...status: ReturnType<typeof StateBuilder.withStatusEffect>[]) => runTestGame({
    actions: [ new PlayCardResponseMessage('status-punisher', 'item') ],
    customRepository: repository,
    stateCustomizer: StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'high-hp-creature', [ 'basic-creature' ]),
        StateBuilder.withHand(0, [{ templateId: 'status-punisher', type: 'item' }]),
        ...status,
    ),
}).state.field.creatures[1][0].damageTaken;

describe('Counting creatures with a status condition', () => {
    it('counts the creature that has it', () => {
        // Poison's own checkup damage doesn't apply until the turn ends
        expect(play(StateBuilder.withStatusEffect(1, 'poison'))).to.equal(30);
    });

    it('counts nothing when no creature has it', () => {
        expect(play()).to.equal(0);
    });
});
