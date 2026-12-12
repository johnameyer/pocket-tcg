import { Message } from '@cards-ts/core';

/**
 * The next coin flip is guaranteed
 */
export class CoinFlipManipulationMessage extends Message {
    readonly type = 'coin-flip-manipulation';

    constructor(
        public readonly effectName: string,
        public readonly result: 'heads' | 'tails',
    ) {
        super([ `${effectName} guarantees the next coin flip will be ${result}!` ]);
    }
}
