import { Message } from '@cards-ts/core';

/**
 * A creature was knocked out
 */
export class KnockedOutMessage extends Message {
    readonly type = 'knocked-out-message';

    constructor(
        public readonly creatureName: string,
        public readonly position: 'active' | 'bench',
    ) {
        super([ `${creatureName}${position === 'bench' ? ' (bench)' : ''}'s card was knocked out!` ]);
    }
}
