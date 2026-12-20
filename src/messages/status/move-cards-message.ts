import { Message } from '@cards-ts/core';
import { CardLocation } from '../../repository/targets/card-target.js';

const cards = (count: number) => `${count} card${count !== 1 ? 's' : ''}`;

/**
 * How many cards an effect moved, and from and to where
 */
export class MoveCardsMessage extends Message {
    readonly type = 'move-cards';

    constructor(
        public readonly effectName: string,
        public readonly count: number,
        public readonly from: CardLocation,
        public readonly to: CardLocation,
    ) {
        super([ `${effectName} moved ${cards(count)} from ${from} to ${to}!` ]);
    }
}
