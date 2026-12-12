import { Message } from '@cards-ts/core';

export type TurnEndCause =
    | { type: 'player', playerId: number }
    | { type: 'effect', effectName: string };

/**
 * A turn ended, by the player or by an effect
 */
export class TurnEndedMessage extends Message {
    readonly type = 'turn-ended';

    constructor(
        public readonly cause: TurnEndCause,
    ) {
        super([ cause.type === 'player' ? `Player ${cause.playerId + 1} ended their turn.` : `${cause.effectName} ends the turn!` ]);
    }
}
