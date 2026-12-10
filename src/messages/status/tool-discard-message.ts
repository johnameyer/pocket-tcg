import { Message, Presentable } from '@cards-ts/core';

/** A tool was discarded from a creature. */
export class ToolDiscardMessage extends Message {
    readonly type = 'tool-discard';

    constructor(components: Presentable[]) {
        super(components);
    }
}
