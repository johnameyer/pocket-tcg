import { Controllers } from '../../controllers/controllers.js';
import { EnergyController } from '../../controllers/energy-controller.js';
import { EnergyZoneDiscardEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { HandlerData } from '../../game-handler.js';
import { EnergyZoneDiscardMessage } from '../../messages/status/energy-zone-discard-message.js';

/**
 * Handler for energy zone discard effects that discard the Energy generated for the player using the effect.
 */
export class EnergyZoneDiscardEffectHandler extends AbstractEffectHandler<EnergyZoneDiscardEffect> {
    /**
     * The Energy Zone is always the one of the player using the effect, so nothing is resolved.
     *
     * @param _effect The energy zone discard effect
     * @returns Empty array (no resolution needed)
     */
    getResolutionRequirements(_effect: EnergyZoneDiscardEffect): ResolutionRequirement[] {
        return [];
    }

    /**
     * Validate if the effect can be applied: there has to be generated Energy to discard.
     *
     * @param handlerData Handler data view
     * @param _effect The energy zone discard effect
     * @param context Effect context
     * @returns True if the player's Energy Zone holds Energy
     */
    canApply(handlerData: HandlerData, _effect: EnergyZoneDiscardEffect, context: EffectContext): boolean {
        return EnergyController.canDiscardCurrentEnergy(handlerData.energy, context.sourcePlayer);
    }

    /**
     * Apply an energy zone discard effect, discarding the Energy generated and producing the next.
     *
     * @param controllers Game controllers
     * @param _effect The energy zone discard effect to apply
     * @param context Effect context
     */
    apply(controllers: Controllers, _effect: EnergyZoneDiscardEffect, context: EffectContext): void {
        const outcome = controllers.energy.discardCurrentEnergy(context.sourcePlayer);
        if (!outcome) {
            return;
        }

        controllers.players.messageAll(new EnergyZoneDiscardMessage(context.effectName, context.sourcePlayer, outcome.discarded, outcome.produced));
    }
}

export const energyZoneDiscardEffectHandler = new EnergyZoneDiscardEffectHandler();
