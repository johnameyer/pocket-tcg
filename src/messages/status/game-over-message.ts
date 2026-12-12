import { Message } from '@cards-ts/core';

export type GameResult =
    | { type: 'winner', playerId: number }
    | { type: 'draw' }
    | { type: 'turn-limit' };

function renderText(result: GameResult): string[] {
    switch (result.type) {
        case 'winner':
            return [ `Player ${result.playerId + 1}`, 'won' ];
        case 'draw':
            return [ 'Tie - Both players met a win condition' ];
        case 'turn-limit':
            return [ 'Tie - Turn limit reached' ];
    }
}

/**
 * The game finished, with a winner or as a tie
 */
export class GameOverMessage extends Message {
    readonly type = 'game-over-message';

    constructor(
        public readonly result: GameResult,
    ) {
        super([ ...renderText(result) ]);
    }
}
