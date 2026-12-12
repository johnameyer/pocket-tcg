import { Message } from '@cards-ts/core';

const cards = (count: number) => `${count} card${count !== 1 ? 's' : ''}`;

export type PeekAndPullOutcome =
    | { type: 'pulled', count: number }
    | { type: 'none-matching', lookedAt: number };

function renderText(effectName: string, outcome: PeekAndPullOutcome): string {
    switch (outcome.type) {
        case 'pulled':
            return `${effectName} put ${cards(outcome.count)} into hand!`;
        case 'none-matching':
            return `${effectName} found no matching cards in the top ${outcome.lookedAt}!`;
    }
}

/**
 * What an effect pulled from the top of the deck
 */
export class PeekAndPullMessage extends Message {
    readonly type = 'peek-and-pull';

    constructor(
        public readonly effectName: string,
        public readonly outcome: PeekAndPullOutcome,
    ) {
        super([ renderText(effectName, outcome) ]);
    }
}
