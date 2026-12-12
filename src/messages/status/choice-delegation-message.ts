import { Message } from '@cards-ts/core';

/**
 * A choice was made on behalf of an effect
 */
export class ChoiceDelegationMessage extends Message {
    readonly type = 'choice-delegation';

    constructor(
        public readonly effectName: string,
        public readonly choiceName: string,
    ) {
        super([ `${effectName} chose ${choiceName}!` ]);
    }
}
