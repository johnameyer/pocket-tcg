import { Message } from '@cards-ts/core';

export type MoveDamageOutcome =
    | { type: 'moved', amount: number }
    | { type: 'no-source' }
    | { type: 'no-destination' }
    | { type: 'nothing-to-move' };

function renderText(effectName: string, outcome: MoveDamageOutcome): string {
    switch (outcome.type) {
        case 'moved':
            return `${effectName} moved ${outcome.amount} damage!`;
        case 'no-source':
            return `${effectName} could not find source!`;
        case 'no-destination':
            return `${effectName} could not find destination!`;
        case 'nothing-to-move':
            return `${effectName} — source has no damage to move!`;
    }
}

/**
 * Damage moved by an effect, or why none was
 */
export class MoveDamageMessage extends Message {
    readonly type = 'move-damage';

    constructor(
        public readonly effectName: string,
        public readonly outcome: MoveDamageOutcome,
    ) {
        super([ renderText(effectName, outcome) ]);
    }
}
