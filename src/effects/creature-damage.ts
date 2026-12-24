import { Controllers } from '../controllers/controllers.js';
import { PendingAttackDamage } from '../controllers/turn-state-controller.js';
import { DamageSource } from '../repository/damage-source-types.js';
import { HpEffectMessage } from '../messages/status/hp-effect-message.js';
import { AttackDamageResolver } from './attack-damage-resolver.js';
import { AttackEffectContext, EffectContext } from './effect-context.js';
import { TriggerProcessor } from './trigger-processor.js';

/** Damage something does to a creature: the one shape every source of damage takes */
export type DamageEvent = {
    /** What deals the damage; an attack's damage is modified and gathered, any other source's lands as it is */
    context: EffectContext;
    playerId: number;
    /** 0 for the Active creature, 1+ for the bench */
    fieldIndex: number;
    amount: number;
};

/**
 * The one path damage takes to a creature, whatever deals it: an attack's printed damage and any damage effect alike.
 *
 * While an attack is gathering its damage (see `openAttack`) its events are collected per creature rather than landing,
 * so the attack's effects are all judged against the state before the attack and each creature takes the attack's damage
 * once: weakness, boosts, prevention and reduction apply to the creature's total, and its when-damaged triggers fire once.
 */
export class CreatureDamage {
    static openAttack(controllers: Controllers): void {
        controllers.turnState.openAttackDamage();
    }

    static deal(controllers: Controllers, event: DamageEvent): void {
        const { context, playerId, fieldIndex, amount } = event;
        if (context.type !== 'attack') {
            this.land(controllers, context, playerId, fieldIndex, amount);
            return;
        }

        const damage: PendingAttackDamage = {
            playerId,
            instanceId: controllers.field.getCardByPosition(playerId, fieldIndex)!.instanceId,
            fieldIndex,
            attackerFieldIndex: controllers.field.getCards(context.sourcePlayer).findIndex(card => card.instanceId === context.attackerInstanceId),
            amount,
        };
        if (controllers.turnState.isAttackDamageOpen()) {
            controllers.turnState.addAttackDamage(damage);
        } else {
            this.landAttackDamage(controllers, context, [ damage ]);
        }
    }

    /**
     * Lands what the attack gathered. Returns the damage the Defending creature took, for the attack's result.
     */
    static settleAttack(controllers: Controllers, context: AttackEffectContext): number {
        return this.landAttackDamage(controllers, context, controllers.turnState.closeAttackDamage());
    }

    private static landAttackDamage(controllers: Controllers, context: AttackEffectContext, events: PendingAttackDamage[]): number {
        const perCreature = new Map<string, PendingAttackDamage>();
        for (const event of events) {
            const gathered = perCreature.get(event.instanceId);
            perCreature.set(event.instanceId, gathered ? { ...gathered, amount: gathered.amount + event.amount } : event);
        }

        // Every creature's damage is worked out before any of it lands, so none of it sees another's
        const modified = [ ...perCreature.values() ].map(damage => ({ damage, amount: AttackDamageResolver.modifyDamage(controllers, context, damage) }));

        let defenderDamage = 0;
        for (const { damage, amount } of modified) {
            const fieldIndex = controllers.field.getCards(damage.playerId).findIndex(card => card.instanceId === damage.instanceId);
            const dealt = this.land(controllers, context, damage.playerId, fieldIndex, amount, damage.instanceId === context.defenderInstanceId);
            if (damage.instanceId === context.defenderInstanceId) {
                defenderDamage = dealt;
            }
        }
        return defenderDamage;
    }

    /** What the damage a context deals to a player's creature counts as: an attack is the opponent's, or the player's own */
    private static damageSourceOf(context: EffectContext, targetPlayerId: number): DamageSource {
        if (context.type !== 'attack') {
            return 'effect';
        }
        return context.sourcePlayer === targetPlayerId ? 'self' : 'attack';
    }

    /**
     * Puts damage on a creature, and tells the players and the creature's when-damaged triggers about it.
     * The attack's result message reports the Defending creature's damage, so it is not announced here as well.
     */
    private static land(
        controllers: Controllers,
        context: EffectContext,
        playerId: number,
        fieldIndex: number,
        amount: number,
        reportedByAttackResult: boolean = false,
    ): number {
        const creature = controllers.field.getCardByPosition(playerId, fieldIndex)!;
        const dealt = controllers.field.applyDamage(playerId, amount, fieldIndex, this.damageSourceOf(context, playerId));
        if (dealt <= 0) {
            return 0;
        }

        if (!reportedByAttackResult) {
            controllers.players.messageAll(new HpEffectMessage(context.effectName, { type: 'damaged', amount: dealt }));
        }

        /*
         * Pass attacker info from context when available so 'attacker' contextual refs resolve.
         */
        const attackerInstanceId = context.type === 'attack' || context.type === 'damaged-trigger' || context.type === 'before-knockout-trigger'
            ? context.attackerInstanceId
            : undefined;
        const attackerPlayerId = context.type === 'attack' ? context.sourcePlayer
            : (context.type === 'damaged-trigger' || context.type === 'before-knockout-trigger')
                ? context.attackerPlayerId
                : undefined;
        TriggerProcessor.processWhenDamaged(controllers, playerId, creature.instanceId, creature.templateId, dealt, attackerInstanceId, attackerPlayerId);
        return dealt;
    }
}
