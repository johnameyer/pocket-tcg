import { Message } from '@cards-ts/core';

export type SwitchDetails =
    | { type: 'sent-out', playerId: number, creatureName: string }
    | { type: 'switched', creatureName: string };

/**
 * A different creature became active
 */
export class SwitchMessage extends Message {
    readonly type = 'switch';

    constructor(
        public readonly switched: SwitchDetails,
    ) {
        super([ switched.type === 'sent-out'
            ? `Player ${switched.playerId + 1} sent out ${switched.creatureName}!`
            : `${switched.creatureName} was switched to active position!` ]);
    }
}
