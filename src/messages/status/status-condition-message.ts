import { Message, Presentable } from '@cards-ts/core';
import { StatusCondition } from '../../repository/effect-types.js';

/**
 * A status condition (sleep/burn/paralysis/confusion/poison) was inflicted, or blocked by a
 * passive effect (e.g. Flower Shield). `condition` is undefined for the "was prevented" case,
 * since no condition actually applied.
 */
export class StatusConditionMessage extends Message {
    readonly type = 'status-condition';

    constructor(
        components: Presentable[],
        public readonly creatureName: string,
        public readonly condition?: StatusCondition,
    ) {
        super(components);
    }
}
