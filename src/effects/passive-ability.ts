import { Controllers } from '../controllers/controllers.js';
import { EffectApplier } from './effect-applier.js';
import { AbilityEffectContext } from './effect-context.js';
import { EffectQueueProcessor } from './effect-queue-processor.js';

/**
 * Registers the passive ability, if it has one, of a creature that has just been placed on the
 * field or has just evolved. The effect is tied to the field instance, which is what knockouts,
 * removal and evolution clear it by.
 */
export function registerPassiveAbility(controllers: Controllers, playerId: number, fieldPosition: number): void {
    const creature = controllers.field.getCardByPosition(playerId, fieldPosition)!;
    const { name, ability } = creature.data;
    if (ability?.trigger.type !== 'passive') {
        return;
    }
    
    const context: AbilityEffectContext = {
        type: 'ability',
        sourcePlayer: playerId,
        effectName: `${name}'s ${ability.name}`,
        creatureInstanceId: creature.instanceId,
        fieldPosition,
        sourceInstanceId: controllers.field.getFieldInstanceId(playerId, fieldPosition)!,
    };
    EffectApplier.applyEffects(ability.effects, controllers, context);
    EffectQueueProcessor.processQueue(controllers);
}
