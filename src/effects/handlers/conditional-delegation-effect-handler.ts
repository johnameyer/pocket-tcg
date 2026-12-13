import { Controllers } from '../../controllers/controllers.js';
import { ConditionalDelegationEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { getEffectValue, getEffectValueFromView, isResolvableFromView } from '../effect-utils.js';
import { HandlerData } from '../../game-handler.js';
import { CardRepository } from '../../repository/card-repository.js';
import { EffectApplier } from '../effect-applier.js';

/**
 * Handler for conditional delegation effects.
 * Evaluates a generic EffectValue as the condition (non-zero = true) and enqueues
 * the trueEffects or falseEffects accordingly.
 *
 * Common conditions:
 *  - Coin flip:   { type: 'coin-flip', headsValue: 1, tailsValue: 0 }
 *  - Multi-flip:  { type: 'coin-flip', headsValue: 1, tailsValue: 0, flipCount: N }
 *                 (sum equals heads count; combine with ComparisonValue for a minimum heads threshold)
 *  - Energy check: { type: 'count', countType: 'energy', fieldCriteria: { player: 'self', position: 'active' } }
 *  - Stadium check: { type: 'stadium-in-play', criteria: { player: 'opponent' } }
 *  - Any ComparisonValue or ConditionalValue
 */
export class ConditionalDelegationEffectHandler extends AbstractEffectHandler<ConditionalDelegationEffect> {
    getResolutionRequirements(_effect: ConditionalDelegationEffect): ResolutionRequirement[] {
        return [];
    }

    canApply(handlerData: HandlerData, effect: ConditionalDelegationEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        const checkBranch = (effects: ConditionalDelegationEffect['trueEffects']) => effects.length > 0 && effects.some(e => EffectApplier.canApplyEffect(e, handlerData, context, cardRepository));
        if (isResolvableFromView(effect.condition)) {
            // The branch taken is already known, so only it can have an effect
            const conditionMet = getEffectValueFromView(effect.condition, handlerData, cardRepository, { sourcePlayer: context.sourcePlayer }) !== 0;
            return checkBranch(conditionMet ? effect.trueEffects : effect.falseEffects);
        }
        // Left to chance (e.g. a coin flip), so either branch may be taken
        return checkBranch(effect.trueEffects) || checkBranch(effect.falseEffects);
    }

    apply(controllers: Controllers, effect: ConditionalDelegationEffect, context: EffectContext): void {
        const conditionValue = getEffectValue(effect.condition, controllers, context);
        const conditionMet = conditionValue !== 0;

        const effectsToApply = conditionMet ? effect.trueEffects : effect.falseEffects;
        if (effectsToApply.length > 0) {
            controllers.effects.pushPendingEffect(effectsToApply, context);
        }
    }
}

export const conditionalDelegationEffectHandler = new ConditionalDelegationEffectHandler();
