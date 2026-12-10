import { Message, Presentable } from '@cards-ts/core';

/** One or more status conditions were cured. */
export class StatusRecoveryMessage extends Message {
    readonly type = 'status-recovery';

    constructor(components: Presentable[]) {
        super(components);
    }
}
