import { Message, Presentable } from '@cards-ts/core';

/** Energy was discarded from a creature (or the effect had nothing to discard). */
export class EnergyDiscardMessage extends Message {
    readonly type = 'energy-discard';

    constructor(components: Presentable[]) {
        super(components);
    }
}
