import { Message, Presentable } from '@cards-ts/core';

/**
 * A pull-evolution effect found no matching evolution card in the deck. The success case
 * broadcasts a real EvolutionMessage instead (the creature really did evolve) - kept separate so
 * card-usage analytics see it the same way any other evolution is seen.
 */
export class PullEvolutionMessage extends Message {
    readonly type = 'pull-evolution';

    constructor(components: Presentable[]) {
        super(components);
    }
}
