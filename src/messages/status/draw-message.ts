import { Message } from '@cards-ts/core';

const cards = (count: number) => `${count} card${count !== 1 ? 's' : ''}`;

export type DrawOutcome =
    | { type: 'drew', count: number, drawer: 'self' | 'opponent' }
    | { type: 'deck-empty' }
    | { type: 'deck-short', requested: number, deckSize: number };

function renderText(effectName: string, outcome: DrawOutcome): string {
    switch (outcome.type) {
        case 'drew':
            return `${effectName} ${outcome.drawer === 'self' ? 'drew' : 'makes the opponent draw'} ${cards(outcome.count)}!`;
        case 'deck-empty':
            return `${effectName} couldn't draw any cards because the deck is empty!`;
        case 'deck-short':
            return `${effectName} couldn't draw all ${outcome.requested} cards because the deck only had ${outcome.deckSize} cards!`;
    }
}

/**
 * What an effect drew, or why it could not
 */
export class DrawMessage extends Message {
    readonly type = 'draw';

    constructor(
        public readonly effectName: string,
        public readonly outcome: DrawOutcome,
    ) {
        super([ renderText(effectName, outcome) ]);
    }
}
