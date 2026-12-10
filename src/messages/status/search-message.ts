import { Message, Presentable } from '@cards-ts/core';

/** Cards found (or not found) via a deck-search effect. */
export class SearchMessage extends Message {
    readonly type = 'search';

    constructor(components: Presentable[]) {
        super(components);
    }
}
