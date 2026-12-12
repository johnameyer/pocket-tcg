import { Message } from '@cards-ts/core';

export type HpEffectOutcome =
    | { type: 'damaged', amount: number }
    | { type: 'damaged-named', amount: number, targetName: string }
    | { type: 'cannot-heal-opponent' }
    | { type: 'target-not-found' };

function renderText(effectName: string, outcome: HpEffectOutcome): string {
    switch (outcome.type) {
        case 'damaged':
            return `${effectName} deals ${outcome.amount} damage!`;
        case 'damaged-named':
            return `${effectName} deals ${outcome.amount} damage to ${outcome.targetName}!`;
        case 'cannot-heal-opponent':
            return `${effectName} cannot heal opponent's creature!`;
        case 'target-not-found':
            return `${effectName} target creature not found!`;
    }
}

/**
 * Damage dealt by an effect, or why an HP effect did nothing
 */
export class HpEffectMessage extends Message {
    readonly type = 'hp-effect';

    constructor(
        public readonly effectName: string,
        public readonly outcome: HpEffectOutcome,
    ) {
        super([ renderText(effectName, outcome) ]);
    }
}
