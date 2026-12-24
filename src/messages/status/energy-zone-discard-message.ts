import { Message } from '@cards-ts/core';
import { AttachableEnergyType } from '../../repository/energy-types.js';

/**
 * An effect discarded the Energy generated in a player's Energy Zone, so that the next Energy was produced
 */
export class EnergyZoneDiscardMessage extends Message {
    readonly type = 'energy-zone-discard';

    constructor(
        public readonly effectName: string,
        public readonly playerId: number,
        public readonly discarded: AttachableEnergyType,
        public readonly produced: AttachableEnergyType,
    ) {
        super([ `${effectName} discards the ${discarded} Energy in the Energy Zone, and ${produced} Energy is produced!` ]);
    }
}
