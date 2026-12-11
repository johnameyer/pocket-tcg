import { Message } from '@cards-ts/core';

export type CuredConditions =
    | { type: 'all' }
    | { type: 'listed', conditions: string[] };

/**
 * An effect cured status conditions
 */
export class StatusRecoveryMessage extends Message {
    readonly type = 'status-recovery';

    constructor(
        public readonly effectName: string,
        public readonly creatureName: string,
        public readonly cured: CuredConditions,
    ) {
        super([ `${effectName} cures ${cured.type === 'all' ? 'all status conditions' : cured.conditions.join(' and ')} from ${creatureName}!` ]);
    }
}
