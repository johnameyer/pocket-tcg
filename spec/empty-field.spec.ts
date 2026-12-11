import { expect } from 'chai';
import { PlayCardResponseMessage } from '../src/messages/response/index.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    supporters: {
        recall: {
            templateId: 'recall',
            name: 'Recall',
            effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'self', position: 'active' }, destination: 'hand' }],
        },
    },
});

describe('A player left with no creatures', () => {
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
