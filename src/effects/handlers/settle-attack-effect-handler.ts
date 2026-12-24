import { Controllers } from '../../controllers/controllers.js';
import { SettleAttackEffect } from '../../repository/effect-types.js';
import { AttackResultMessage } from '../../messages/status/index.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../effect-handler.js';
import { CreatureDamage } from '../creature-damage.js';
import { EffectQueueProcessor } from '../effect-queue-processor.js';
import { TriggerProcessor } from '../trigger-processor.js';

/**
 * Handler for the effect that closes an attack (see `SettleAttackEffect`): the last of the attack's own effects,
 * so the damage of every effect before it, including ones that waited on a player's choice, lands together.
 */
export class SettleAttackEffectHandler extends AbstractEffectHandler<SettleAttackEffect> {
    getResolutionRequirements(): ResolutionRequirement[] {
        return [];
    }

    apply(controllers: Controllers, effect: SettleAttackEffect, context: EffectContext): void {
        if (context.type !== 'attack') {
            throw new Error(`Cannot settle an attack from a ${context.type} context`);
        }

        // What earlier effects handed on joins the damage; if one of those waits on a choice, settling waits behind it
        EffectQueueProcessor.processQueue(controllers);
        const pendingSelection = controllers.turnState.getPendingSelection();
        if (pendingSelection) {
            controllers.turnState.setPendingSelection({ ...pendingSelection, continuationEffects: [ ...(pendingSelection.continuationEffects ?? []), effect ] });
            return;
        }

        const damageDealt = CreatureDamage.settleAttack(controllers, context);

        // Process any effects triggered by the attack's damage (Rocky Helmet, Poison Barb, etc.)
        EffectQueueProcessor.processQueue(controllers);

        // Process before-knockout triggers for any cards knocked out during this attack
        for (let playerId = 0; playerId < controllers.players.count; playerId++) {
            for (const [ fieldIndex, card ] of controllers.field.getCards(playerId).entries()) {
                if (card.damageTaken >= controllers.field.getMaxHp(playerId, fieldIndex)) {
                    TriggerProcessor.processBeforeKnockout(controllers, playerId, card.instanceId, card.templateId, controllers.field.getLastDamageSource(playerId, fieldIndex), context.attackerInstanceId, context.sourcePlayer);
                }
            }
        }
        EffectQueueProcessor.processQueue(controllers);

        // The Defending creature may have been moved by the attack's effects
        const defenderIndex = controllers.field.getCards(context.defenderPlayerId).findIndex(card => card.instanceId === context.defenderInstanceId);
        const defender = controllers.field.getCardByPosition(context.defenderPlayerId, defenderIndex)!;
        const remainingHp = Math.max(0, controllers.field.getMaxHp(context.defenderPlayerId, defenderIndex) - defender.damageTaken);
        controllers.players.messageAll(new AttackResultMessage(effect.attackerName, effect.attackName, damageDealt, defender.data.name, remainingHp));
    }
}

export const settleAttackEffectHandler = new SettleAttackEffectHandler();
