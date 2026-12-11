import { Message } from '@cards-ts/core';
import { StatusCondition } from '../../repository/effect-types.js';

export type StatusConditionOutcome =
    | { type: 'applied', condition: StatusCondition }
    | { type: 'prevented' };

const appliedText: Record<StatusCondition, (effectName: string, creatureName: string) => string> = {
    poison: (effectName, creatureName) => `${effectName} inflicts poison on ${creatureName}!`,
    burn: (effectName, creatureName) => `${effectName} inflicts burn on ${creatureName}!`,
    paralysis: (effectName, creatureName) => `${effectName} inflicts paralysis on ${creatureName}!`,
    sleep: (effectName, creatureName) => `${effectName} puts ${creatureName} to sleep!`,
    confusion: (effectName, creatureName) => `${effectName} confuses ${creatureName}!`,
};

function renderText(effectName: string, creatureName: string, outcome: StatusConditionOutcome): string {
    return outcome.type === 'applied'
        ? appliedText[outcome.condition](effectName, creatureName)
        : `${effectName} was prevented on ${creatureName}!`;
}

/**
 * An effect applied, or failed to apply, a status condition
 */
export class StatusConditionMessage extends Message {
    readonly type = 'status-condition';

    constructor(
        public readonly effectName: string,
        public readonly creatureName: string,
        public readonly outcome: StatusConditionOutcome,
    ) {
        super([ renderText(effectName, creatureName, outcome) ]);
    }
}
