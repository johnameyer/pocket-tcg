import { Message } from '@cards-ts/core';

export type ShuffledCards = 'deck' | 'hand' | 'opponent-hand';

function renderText(effectName: string, shuffled: ShuffledCards): string {
    switch (shuffled) {
        case 'deck':
            return `${effectName} shuffles the deck!`;
        case 'hand':
            return `${effectName} shuffles the hand into the deck!`;
        case 'opponent-hand':
            return `${effectName} shuffles the opponent's hand into the deck!`;
    }
}

/**
 * An effect shuffled a deck, or a hand into a deck
 */
export class ShuffleMessage extends Message {
    readonly type = 'shuffle';

    constructor(
        public readonly effectName: string,
        public readonly shuffled: ShuffledCards,
    ) {
        super([ renderText(effectName, shuffled) ]);
    }
}
