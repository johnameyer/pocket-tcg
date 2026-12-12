import { Message } from '@cards-ts/core';

/**
 * An effect found no evolution in the deck
 */
export class PullEvolutionMessage extends Message {
    readonly type = 'pull-evolution';

    constructor(
        public readonly effectName: string,
        public readonly creatureName: string,
    ) {
        super([ `${effectName} found no valid evolution in deck for ${creatureName}!` ]);
    }
}
