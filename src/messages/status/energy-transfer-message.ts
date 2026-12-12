import { Message } from '@cards-ts/core';

/**
 * How much energy an effect moved
 */
export class EnergyTransferMessage extends Message {
    readonly type = 'energy-transfer';

    constructor(
        public readonly effectName: string,
        public readonly transferred: number,
    ) {
        super([ transferred > 0 ? `${effectName} transferred ${transferred} energy!` : `${effectName} could not transfer energy!` ]);
    }
}
