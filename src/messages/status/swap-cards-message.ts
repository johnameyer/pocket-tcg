import { Message, Presentable } from '@cards-ts/core';

/** A swap-cards effect (discard N, draw M) resolved. */
export class SwapCardsMessage extends Message {
    readonly type = 'swap-cards';

    constructor(components: Presentable[]) {
        super(components);
    }
}
