import { Message } from '@cards-ts/core';

const cards = (count: number) => `${count} card${count !== 1 ? 's' : ''}`;

export type HandDiscardOutcome =
    | { type: 'discarded', count: number }
    | { type: 'shuffled', count: number }
    | { type: 'nothing-eligible' }
    | { type: 'empty-hand', playerId: number };

function renderText(effectName: string, outcome: HandDiscardOutcome): string {
    switch (outcome.type) {
        case 'discarded':
            return `${effectName} discards ${cards(outcome.count)}!`;
        case 'shuffled':
            return `${effectName} shuffles ${cards(outcome.count)} from hand into the deck!`;
        case 'nothing-eligible':
            return `${effectName} has no cards to discard!`;
        case 'empty-hand':
            return `${effectName} has no cards to discard for player ${outcome.playerId}!`;
    }
}

/**
 * What an effect did with cards from a hand
 */
export class HandDiscardMessage extends Message {
    readonly type = 'hand-discard';

    constructor(
        public readonly effectName: string,
        public readonly outcome: HandDiscardOutcome,
    ) {
        super([ renderText(effectName, outcome) ]);
    }
}
