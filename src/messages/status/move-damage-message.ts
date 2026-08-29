import { Message, Presentable } from '@cards-ts/core';

/** Damage was moved from one creature to another, or the effect couldn't proceed. */
export class MoveDamageMessage extends Message {
    readonly type = 'move-damage';

    constructor(components: Presentable[]) {
        super(components);
    }
}
