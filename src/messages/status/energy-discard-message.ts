import { Message } from '@cards-ts/core';

export type EnergyDiscardOutcome =
    | { type: 'discarded', count: number }
    | { type: 'nothing-to-discard' }
    | { type: 'source-not-found' };

function renderText(effectName: string, outcome: EnergyDiscardOutcome): string {
    switch (outcome.type) {
        case 'discarded':
            return `${effectName} discarded ${outcome.count} energy!`;
        case 'nothing-to-discard':
            return `${effectName} could not discard any energy`;
        case 'source-not-found':
            return `${effectName} source creature not found!`;
    }
}

/**
 * What energy an effect discarded, or why it could not
 */
export class EnergyDiscardMessage extends Message {
    readonly type = 'energy-discard';

    constructor(
        public readonly effectName: string,
        public readonly outcome: EnergyDiscardOutcome,
    ) {
        super([ renderText(effectName, outcome) ]);
    }
}
