import { Message } from '@cards-ts/core';

/**
 * A confused creature hurt itself
 */
export class ConfusionSelfDamageMessage extends Message {
    readonly type = 'confusion-self-damage';

    constructor(
        public readonly creatureName: string,
    ) {
        super([ `${creatureName} is confused and hurt itself in its confusion!` ]);
    }
}
