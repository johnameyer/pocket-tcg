import { Message } from '@cards-ts/core';

/**
 * An effect discarded the stadium in play
 */
export class StadiumDiscardMessage extends Message {
    readonly type = 'stadium-discard';

    constructor(
        public readonly effectName: string,
        public readonly stadiumName: string,
    ) {
        super([ `${effectName} discards ${stadiumName}!` ]);
    }
}
