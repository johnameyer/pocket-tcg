import { Message, Presentable } from '@cards-ts/core';

/** A passive effect (tool/ability/stadium/etc.) was registered and is now active. */
export class PassiveEffectActivatedMessage extends Message {
    readonly type = 'passive-effect-activated';

    constructor(components: Presentable[]) {
        super(components);
    }
}
