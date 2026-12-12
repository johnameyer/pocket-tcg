import { Message } from '@cards-ts/core';

export type SwapDraw = { type: 'exactly' | 'up-to', count: number };

/**
 * An effect made a player discard and redraw
 */
export class SwapCardsMessage extends Message {
    readonly type = 'swap-cards';

    constructor(
        public readonly effectName: string,
        public readonly discarded: number,
        public readonly draw: SwapDraw,
    ) {
        super([ `${effectName} causes you to discard ${discarded} card(s) and draw ${draw.type === 'up-to' ? 'up to ' : ''}${draw.count} card(s)!` ]);
    }
}
