import { Message, Presentable } from '@cards-ts/core';

/** A field card was returned to hand, shuffled into the deck, or discarded. */
export class RemoveFieldCardMessage extends Message {
    readonly type = 'remove-field-card';

    constructor(components: Presentable[]) {
        super(components);
    }
}
