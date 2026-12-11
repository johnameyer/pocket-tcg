import { Message, Presentable } from '@cards-ts/core';

function generateMessage(result: string): Presentable[] {
    return [ result ];
}

/**
 * Class that announces the result of a finished game
 */
export class GameOverMessage extends Message {

    public readonly type = 'game-over-message';

    /**
     * @param result who won, or why the game was a tie
     */
    constructor(public readonly result: string) {
        super(generateMessage(result));
    }
}
