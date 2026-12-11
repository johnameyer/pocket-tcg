import { Message } from '@cards-ts/core';

/**
 * Damage taken from a status condition during checkup
 */
export class StatusEffectDamageMessage extends Message {
    readonly type = 'status-effect-damage';

    constructor(
        public readonly playerId: number,
        public readonly damageType: 'poison' | 'burn',
        public readonly damage: number,
    ) {
        super([ `Player ${playerId + 1}'s card takes ${damage} ${damageType} damage!` ]);
    }
}
