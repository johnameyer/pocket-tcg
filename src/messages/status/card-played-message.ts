import { Message } from '@cards-ts/core';

export type PlayedCardType = 'creature' | 'item' | 'supporter' | 'stadium';

function renderText(playerName: string, cardName: string, cardType: PlayedCardType): string {
    switch (cardType) {
        case 'creature':
            return `${playerName} played ${cardName} to the bench!`;
        case 'stadium':
            return `${playerName} played ${cardName}!`;
        case 'item':
        case 'supporter':
            return `${playerName} played ${cardName}.`;
    }
}

/**
 * A creature, item, supporter or stadium card being played. Tools are attached to a creature,
 * so they have their own ToolPlayedMessage.
 */
export class CardPlayedMessage extends Message {
    readonly type = 'card-played';

    constructor(
        public readonly playerId: number,
        public readonly playerName: string,
        public readonly cardTemplateId: string,
        public readonly cardName: string,
        public readonly cardType: PlayedCardType,
    ) {
        super([ renderText(playerName, cardName, cardType) ]);
    }
}
