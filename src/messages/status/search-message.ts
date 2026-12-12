import { Message } from '@cards-ts/core';

const cards = (count: number) => `${count} card${count !== 1 ? 's' : ''}`;

export type SearchOutcome =
    | { type: 'found', count: number }
    | { type: 'none-matching' };

/**
 * What a search effect found
 */
export class SearchMessage extends Message {
    readonly type = 'search';

    constructor(
        public readonly effectName: string,
        public readonly outcome: SearchOutcome,
    ) {
        super([ outcome.type === 'found' ? `${effectName} found ${cards(outcome.count)}!` : `${effectName} found no matching cards!` ]);
    }
}
