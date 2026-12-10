import { Message, Presentable } from '@cards-ts/core';

/**
 * A creature was switched into (or promoted to) the active position - shared between a
 * switch-effect and the player's own SelectActiveCardResponseMessage handling in event-handler.ts,
 * since both represent the exact same thing.
 */
export class SwitchMessage extends Message {
    readonly type = 'switch';

    constructor(components: Presentable[]) {
        super(components);
    }
}
