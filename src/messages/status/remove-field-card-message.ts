import { Message } from '@cards-ts/core';

function renderText(effectName: string, creatureName: string, destination: 'hand' | 'deck' | 'discard'): string {
    switch (destination) {
        case 'hand':
            return `${effectName} returned ${creatureName} to hand!`;
        case 'deck':
            return `${effectName} shuffled ${creatureName} into the deck!`;
        case 'discard':
            return `${effectName} discarded ${creatureName}!`;
    }
}

/**
 * A creature was removed from the field
 */
export class RemoveFieldCardMessage extends Message {
    readonly type = 'remove-field-card';

    constructor(
        public readonly effectName: string,
        public readonly creatureName: string,
        public readonly destination: 'hand' | 'deck' | 'discard',
    ) {
        super([ renderText(effectName, creatureName, destination) ]);
    }
}
