import { Controllers } from '../../controllers/controllers.js';
import { StadiumDiscardEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { HandlerData } from '../../game-handler.js';
import { StadiumDiscardMessage } from '../../messages/status/stadium-discard-message.js';

/**
 * Handler for stadium discard effects that remove the stadium in play.
 */
export class StadiumDiscardEffectHandler extends AbstractEffectHandler<StadiumDiscardEffect> {
    /**
     * Stadium discard effects require no target resolution - there is at most one stadium in play.
     *
     * @param _effect The stadium discard effect
     * @returns Empty array (no resolution needed)
     */
    getResolutionRequirements(_effect: StadiumDiscardEffect): ResolutionRequirement[] {
        return [];
    }

    /**
     * Validate if stadium discard effect can be applied.
     * Effect should only be playable if there is a stadium in play.
     *
     * @param handlerData Handler data view
     * @returns True if a stadium is in play, false otherwise
     */
    canApply(handlerData: HandlerData): boolean {
        return handlerData.stadium.activeStadium !== undefined;
    }

    /**
     * Apply a stadium discard effect, discarding the stadium in play to the discard pile of the player who played it.
     *
     * @param controllers Game controllers
     * @param effect The stadium discard effect to apply
     * @param context Effect context
     */
    apply(controllers: Controllers, effect: StadiumDiscardEffect, context: EffectContext): void {
        const activeStadium = controllers.stadium.getActiveStadium();
        if (!activeStadium) {
            return;
        }

        controllers.stadium.discardStadium();

        controllers.players.messageAll(new StadiumDiscardMessage(context.effectName, activeStadium.name));
    }
}

export const stadiumDiscardEffectHandler = new StadiumDiscardEffectHandler();
