import { Message, Presentable } from '@cards-ts/core';

/**
 * A non-heal HP effect (damage) resolved, or was rejected (can't heal an opponent's creature,
 * target not found). The heal success case already broadcasts HealResultMessage.
 */
export class HpEffectMessage extends Message {
    readonly type = 'hp-effect';

    constructor(components: Presentable[]) {
        super(components);
    }
}
