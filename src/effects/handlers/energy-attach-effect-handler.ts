import { Controllers } from '../../controllers/controllers.js';
import { EnergyAttachEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { getEffectValue, getCreatureFromTarget } from '../effect-utils.js';
import { HandlerData } from '../../game-handler.js';
import { TriggerProcessor } from '../trigger-processor.js';
import { CardRepository } from '../../repository/card-repository.js';
import { FieldTargetResolver } from '../target-resolvers/field-target-resolver.js';
import { EnergyAttachMessage } from '../../messages/status/energy-attach-message.js';
import { EnergyAttachedMessage } from '../../messages/status/energy-attached-message.js';

/**
 * Handler for energy attach effects that attach energy to creatures.
 */
export class EnergyAttachEffectHandler extends AbstractEffectHandler<EnergyAttachEffect> {
    /**
     * Validate if an energy attach effect can be applied: some creature must match its target.
     * 
     * @param handlerData Handler data view
     * @param effect The energy attach effect to validate
     * @param context Effect context
     * @returns True if the effect can be applied, false otherwise
     */
    canApply(handlerData: HandlerData, effect: EnergyAttachEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        return FieldTargetResolver.isTargetAvailable(effect.target, handlerData, context, cardRepository);
    }

    /**
     * Get the resolution requirements for an energy attach effect.
     * 
     * @param effect The energy attach effect to get resolution requirements for
     * @returns Array of resolution requirements
     */
    getResolutionRequirements(effect: EnergyAttachEffect): ResolutionRequirement[] {
        return [
            { targetProperty: 'target', target: effect.target, required: true },
        ];
    }
    
    /**
     * Apply a fully resolved energy attach effect.
     * This is called after all targets have been resolved.
     * 
     * @param controllers Game controllers
     * @param effect The energy attach effect to apply (with resolved targets)
     * @param context Effect context
     */
    apply(controllers: Controllers, effect: EnergyAttachEffect, context: EffectContext): void {
        const amount = getEffectValue(effect.amount, controllers, context);
        const energyType = effect.energyType;

        if (effect.target.type !== 'resolved') {
            throw new Error(`Expected resolved target, got ${effect.target?.type || 'undefined'}`);
        }
        
        const targets = effect.target.targets;
        
        if (targets.length === 0) {
            controllers.players.messageAll(new EnergyAttachMessage(context.effectName, 'no-valid-targets'));
            return;
        }
        
        for (const target of targets) {
            const { playerId, fieldIndex } = target;
            
            const fieldInstanceId = controllers.field.getFieldInstanceId(playerId, fieldIndex);
            if (!fieldInstanceId) {
                controllers.players.messageAll(new EnergyAttachMessage(context.effectName, 'target-not-found'));
                continue;
            }
            
            const targetCreature = getCreatureFromTarget(controllers, playerId, fieldIndex);
            if (!targetCreature) {
                continue;
            }
            
            const creatureName = targetCreature.data.name;
            
            const success = controllers.energy.attachSpecificEnergyToInstance(
                fieldInstanceId, 
                energyType, 
                amount,
            );
            
            if (success) {
                controllers.players.messageAll(new EnergyAttachedMessage(energyType, creatureName, context.sourcePlayer + 1));
                
                TriggerProcessor.processEnergyAttachment(
                    controllers,
                    playerId,
                    fieldInstanceId,
                    energyType,
                );
            }
        }
    }
}

export const energyAttachEffectHandler = new EnergyAttachEffectHandler();
