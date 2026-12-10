import { expect } from 'chai';
import { gameFactory } from '../src/index.js';
import { mockRepository } from './mock-repository.js';

describe('Turn order after setup', () => {
    it('gives the first turn to the first player once both players have set up', () => {
        const factory = gameFactory(mockRepository);
        const deck = Array.from({ length: 20 }, () => 'basic-creature');
        const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
        const driver = factory.getGameDriver(handlers, { initialDecks: [ deck, deck ], maxHandSize: 10, maxTurns: 30 }, [ 'First', 'Second' ]);

        driver.resume();
        // One response from each player completes setup
        for (let player = 0; player < 2; player++) {
            driver.handleSyncResponses();
            driver.resume();
        }

        const state = driver.getState();
        expect(state.setup.playersReady).to.deep.equal([ true, true ]);
        expect(state.turn).to.equal(0);
        expect(state.waiting.waiting).to.deep.equal([ 0 ]);
    });
});
