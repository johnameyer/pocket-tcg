import { Message, Presentable } from '@cards-ts/core';

/** Cards were peeked at (top N of the deck) and matching ones pulled into hand, or none matched. */
export class PeekAndPullMessage extends Message {
    readonly type = 'peek-and-pull';

    constructor(components: Presentable[]) {
        super(components);
    }
}
