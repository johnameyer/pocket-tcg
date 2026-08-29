import { Message, Presentable } from '@cards-ts/core';

/**
 * An energy-attach effect couldn't proceed (no valid targets, target creature not found). The
 * success case broadcasts the real EnergyAttachedMessage instead.
 */
export class EnergyAttachMessage extends Message {
    readonly type = 'energy-attach';

    constructor(components: Presentable[]) {
        super(components);
    }
}
