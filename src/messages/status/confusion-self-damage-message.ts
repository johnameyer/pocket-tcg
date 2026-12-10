import { Message, Presentable } from '@cards-ts/core';

/** An attack failed due to confusion and the attacker hurt itself. */
export class ConfusionSelfDamageMessage extends Message {
    readonly type = 'confusion-self-damage';

    constructor(components: Presentable[]) {
        super(components);
    }
}
