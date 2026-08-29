import { Message, Presentable } from '@cards-ts/core';

/**
 * A deck was shuffled. Shared across every effect handler that announces this same bare fact
 * (ShuffleEffectHandler, SearchEffectHandler, PeekAndPullEffectHandler) - they all mean the exact
 * same thing regardless of which effect triggered it. Handlers whose shuffle message also carries
 * effect-specific detail (e.g. "shuffled N cards from hand into the deck") keep that in their own
 * message class instead, since that's not just "the deck was shuffled".
 */
export class ShuffleMessage extends Message {
    readonly type = 'shuffle';

    constructor(components: Presentable[]) {
        super(components);
    }
}
