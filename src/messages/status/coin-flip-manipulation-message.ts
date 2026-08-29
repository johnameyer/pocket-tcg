import { Message, Presentable } from '@cards-ts/core';

/** An effect guaranteed the outcome of the next coin flip. */
export class CoinFlipManipulationMessage extends Message {
    readonly type = 'coin-flip-manipulation';

    constructor(components: Presentable[]) {
        super(components);
    }
}
