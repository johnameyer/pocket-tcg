import { Message, Presentable } from '@cards-ts/core';

/** Cards drawn (or a failure to draw) via a draw effect. */
export class DrawMessage extends Message {
    readonly type = 'draw';

    constructor(components: Presentable[]) {
        super(components);
    }
}
