import { Message } from '@cards-ts/core';

/**
 * A tool card being attached to a creature
 */
export class ToolPlayedMessage extends Message {
    readonly type = 'tool-played';

    constructor(
        public readonly playerId: number,
        public readonly playerName: string,
        public readonly cardTemplateId: string,
        public readonly cardName: string,
        public readonly targetPlayerId: number,
        public readonly targetFieldPosition: number,
        public readonly targetCardTemplateId: string,
        public readonly targetCardName: string,
    ) {
        super([ `${playerName} attached ${cardName} to ${targetCardName}!` ]);
    }
}
