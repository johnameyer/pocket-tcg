import { Message, Presentable } from '@cards-ts/core';

/** Energy was moved from one creature to another (or the effect had nothing to transfer). */
export class EnergyTransferMessage extends Message {
    readonly type = 'energy-transfer';

    constructor(components: Presentable[]) {
        super(components);
    }
}
