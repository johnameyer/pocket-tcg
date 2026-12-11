import { Message } from '@cards-ts/core';

/**
 * A passive effect started applying
 */
export class PassiveEffectActivatedMessage extends Message {
    readonly type = 'passive-effect-activated';

    constructor(
        public readonly effectName: string,
    ) {
        super([ `${effectName} is now active!` ]);
    }
}
