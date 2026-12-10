import { Message, Presentable } from '@cards-ts/core';

/**
 * A player's turn ended - shared between the end-turn effect handler and event-handler.ts's own
 * 'end-turn-response' handling, since both represent the same thing.
 */
export class TurnEndedMessage extends Message {
    readonly type = 'turn-ended';

    constructor(components: Presentable[]) {
        super(components);
    }
}
