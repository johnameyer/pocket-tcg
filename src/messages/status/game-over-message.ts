import { Message } from '@cards-ts/core';

export type GameResult =
    | { type: 'winner', playerId: number }
    | { type: 'turn-limit' };

function renderText(result: GameResult): string[] {
    return result.type === 'winner' ? [ `Player ${result.playerId + 1}`, 'won' ] : [ 'Tie - Turn limit reached' ];
}

/**
 * The game finished
 */
export class GameOverMessage extends Message {
    readonly type = 'game-over-message';

    constructor(
        public readonly result: GameResult,
    ) {
        super([ ...renderText(result) ]);
    }
}
