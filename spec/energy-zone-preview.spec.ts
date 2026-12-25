import { expect } from 'chai';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from './helpers/state-builder.js';
import { testCreature } from './helpers/card-fixtures.js';
import { runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';

describe('Energy Zone preview', () => {
    const repository = new MockCardRepository({ creatures: { attacker: testCreature('attacker') }});
    const setup = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'attacker'),
        StateBuilder.withCreatures(1, 'attacker'),
        StateBuilder.withNextEnergy(1, 'grass'),
    );

    it('produces the Energy that was shown as next when the turn comes round', () => {
        const { state } = runTestGame({ actions: [ new EndTurnResponseMessage() ], customRepository: repository, stateCustomizer: setup });

        expect(state.energy.currentEnergy[1]).to.equal('grass');
        expect(state.energy.nextEnergy[1]).to.not.equal(null, 'A new Energy should be previewed');
    });
});
