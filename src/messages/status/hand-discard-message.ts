import { Message, Presentable } from '@cards-ts/core';

/** Cards were discarded (or shuffled) from a player's hand. */
export class HandDiscardMessage extends Message {
    readonly type = 'hand-discard';

    constructor(components: Presentable[]) {
        super(components);
    }
}
