import { expect } from 'chai';
import { TurnCounterController } from '../src/controllers/turn-counter-controller.js';

describe('Turn Counter', () => {
    describe('getRound', () => {
        it('counts one turn per player in each round', () => {
            expect(TurnCounterController.getRound({ turnNumber: 1, playerCount: 2 })).to.equal(0, 'Both players take their first turn in round 0');
            expect(TurnCounterController.getRound({ turnNumber: 2, playerCount: 2 })).to.equal(1, 'The first player starts round 1');
            expect(TurnCounterController.getRound({ turnNumber: 5, playerCount: 3 })).to.equal(1, 'Three players take three turns per round');
        });
    });

    describe('isOpeningTurn', () => {
        it('is the opening turn of the game only on turn 0', () => {
            expect(TurnCounterController.isOpeningTurn({ turnNumber: 0, playerCount: 2 })).to.equal(true, 'Turn 0 is the opening turn, taken by the player going first');
            expect(TurnCounterController.isOpeningTurn({ turnNumber: 1, playerCount: 2 })).to.equal(false, 'Turn 1 is the second player\'s turn');
        });
    });

    describe('isFirstTurnOf', () => {
        it('is each player\'s own first turn during the first round', () => {
            const state = { turnNumber: 1, playerCount: 2 };

            expect(TurnCounterController.isFirstTurnOf(state, 1, 1)).to.equal(true, 'Turn 1 is the second player\'s first turn');
            expect(TurnCounterController.isFirstTurnOf(state, 0, 1)).to.equal(false, 'It is not the first player\'s turn');
        });

        it('is no player\'s first turn after the first round', () => {
            expect(TurnCounterController.isFirstTurnOf({ turnNumber: 2, playerCount: 2 }, 0, 0)).to.equal(false, 'Turn 2 is the first player\'s second turn');
            expect(TurnCounterController.isFirstTurnOf({ turnNumber: 3, playerCount: 2 }, 1, 1)).to.equal(false, 'Turn 3 is the second player\'s second turn');
        });

        it('spans as many turns as there are players', () => {
            const state = { turnNumber: 2, playerCount: 3 };

            expect(TurnCounterController.isFirstTurnOf(state, 2, 2)).to.equal(true, 'Turn 2 is the third player\'s first turn');
            expect(TurnCounterController.isFirstTurnOf({ turnNumber: 3, playerCount: 3 }, 0, 0)).to.equal(false, 'Turn 3 is the first player\'s second turn');
        });
    });
});
