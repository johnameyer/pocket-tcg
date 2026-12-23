import { Message } from '@cards-ts/core';
import { CardLocation } from '../../repository/targets/card-target.js';

/**
 * How many cards an effect made that were not from a deck, and where they went
 */
export class CreateCardsMessage extends Message {
    readonly type = 'create-cards';

    constructor(
        public readonly effectName: string,
        public readonly count: number,
        public readonly to: CardLocation,
    ) {
        super([ `${effectName} created ${count} card${count !== 1 ? 's' : ''} in ${to}!` ]);
    }
}
