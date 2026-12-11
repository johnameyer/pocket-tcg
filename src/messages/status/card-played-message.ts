import { Message } from '@cards-ts/core';

export type PlayedCardType = 'creature' | 'item' | 'supporter' | 'tool' | 'stadium';

function renderText(playerName: string, cardName: string, cardType: PlayedCardType, targetCardName?: string): string {
    switch (cardType) {
        case 'creature':
            return `${playerName} played ${cardName} to the bench!`;
        case 'tool':
            return `${playerName} attached ${cardName} to ${targetCardName}!`;
        case 'stadium':
            return `${playerName} played ${cardName}!`;
        default:
            return `${playerName} played ${cardName}.`;
    }
}

/**
 * A card of any playable type (creature, item, supporter, tool, stadium) being played.
 * Previously one near-identical class per cardType (CreaturePlayedMessage, ItemPlayedMessage,
 * SupporterPlayedMessage, ToolPlayedMessage, StadiumPlayedMessage) - merged since they only ever
 * differed in rendered text and the cardType they hardcoded, not in what they represent.
 */
export class CardPlayedMessage extends Message {
    readonly type = 'card-played';

    constructor(
        public readonly playerId: number,
        public readonly playerName: string,
        public readonly cardTemplateId: string,
        public readonly cardName: string,
        public readonly cardType: PlayedCardType,
        /** Tool-only: the creature's owning player/field position/template id it was attached to. */
        public readonly targetPlayerId?: number,
        public readonly targetFieldPosition?: number,
        public readonly targetCardTemplateId?: string,
        public readonly targetCardName?: string,
    ) {
        super([ renderText(playerName, cardName, cardType, targetCardName) ]);
    }
}
