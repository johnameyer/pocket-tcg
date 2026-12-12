import { Message } from '@cards-ts/core';

export type EnergyAttachFailure = 'no-valid-targets' | 'target-not-found';

/**
 * An effect could not attach energy
 */
export class EnergyAttachMessage extends Message {
    readonly type = 'energy-attach';

    constructor(
        public readonly effectName: string,
        public readonly failure: EnergyAttachFailure,
    ) {
        super([ failure === 'no-valid-targets' ? `${effectName} has no valid targets` : `${effectName} target creature not found!` ]);
    }
}
