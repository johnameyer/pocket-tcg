import { expect } from 'chai';
import { gameFactory } from '../src/index.js';
import { CardRepository } from '../src/repository/card-repository.js';
import { mockRepository } from './mock-repository.js';

describe('Deck validation', () => {
    const deck = [ 'basic-creature', 'basic-creature' ];

    const createGame = (repository: CardRepository) => {
        const factory = gameFactory(repository);
        const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
        return factory.getGameDriver(handlers, { initialDecks: [ deck, deck ], maxHandSize: 10, maxTurns: 30 }, [ 'First', 'Second' ]);
    };

    it('validates the same deck separately for each card repository', () => {
        createGame(mockRepository);

        expect(() => createGame(new CardRepository())).to.throw('Card not found: basic-creature');
    });
});
