import { Message } from '@cards-ts/core';

/**
 * An effect discarded a tool
 */
export class ToolDiscardMessage extends Message {
    readonly type = 'tool-discard';

    constructor(
        public readonly effectName: string,
        public readonly toolName: string,
        public readonly creatureName: string,
    ) {
        super([ `${effectName} discards ${toolName} from ${creatureName}!` ]);
    }
}
