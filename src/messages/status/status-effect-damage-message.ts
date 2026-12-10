import { Message, Presentable } from '@cards-ts/core';

/** Between-turn damage from an active status condition (poison or burn). */
export class StatusEffectDamageMessage extends Message {
    readonly type = 'status-effect-damage';

    constructor(
        components: Presentable[],
        public readonly playerId: number,
        public readonly damageType: 'poison' | 'burn',
        public readonly damage: number,
    ) {
        super(components);
    }
}
