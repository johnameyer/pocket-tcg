import { Controllers } from '../../controllers/controllers.js';
import { ChoiceDelegationEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { HandlerData } from '../../game-handler.js';
import { CardRepository } from '../../repository/card-repository.js';
import { EffectApplier } from '../effect-applier.js';
import { EffectQueueProcessor } from '../effect-queue-processor.js';
import { ChoiceDelegationMessage } from '../../messages/status/choice-delegation-message.js';
import { ChoiceOption } from '../../repository/targets/choice-target.js';
import { ControllerUtils } from '../../utils/controller-utils.js';

/**
 * Handler for choice delegation effects.
 * Declares a `ChoiceTarget` requirement (`choice`) built from `options`, filtered to the
 * options that can apply; the generic ResolutionRequirement pipeline in effect-applier.ts
 * resolves it - auto-resolving if there's only one such option, otherwise pausing on a
 * `PendingChoiceSelection` until the player responds. apply() only ever sees the
 * fully-resolved choice and enqueues the matching option's effects.
 *
 * Note: This effect should be the last (or only) effect in an effects array
 * because it interrupts further effect processing until the player responds.
 */
export class ChoiceDelegationEffectHandler extends AbstractEffectHandler<ChoiceDelegationEffect> {
    getResolutionRequirements(effect: ChoiceDelegationEffect): ResolutionRequirement[] {
        // Once the choice is made the requirement is already satisfied, so no one is asked again
        const chooser = effect.choice.type === 'resolved' ? 'self' : effect.choice.chooser;
        return [
            {
                targetProperty: 'choice',
                target: {
                    type: 'single-choice',
                    chooser,
                    choices: effect.options.map(option => ({ name: option.name, value: option.name })),
                },
                required: true,
                // Only offer options that would do something, while keeping deliberately empty ones (e.g. "Do Nothing")
                filter: (candidate, _resolved, controllers, context) => {
                    const option = effect.options.find(option => option.name === (candidate as ChoiceOption).value)!;
                    if (option.effects.length === 0) {
                        return true;
                    }
                    const handlerData = ControllerUtils.createPlayerView(controllers, context.sourcePlayer);
                    return option.effects.some(e => EffectApplier.canApplyEffect(e, handlerData, context, controllers.cardRepository.cardRepository));
                },
            },
        ];
    }

    canApply(handlerData: HandlerData, effect: ChoiceDelegationEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        return effect.options.some(option => option.effects.length > 0 && option.effects.some(e => EffectApplier.canApplyEffect(e, handlerData, context, cardRepository)));
    }

    apply(controllers: Controllers, effect: ChoiceDelegationEffect, context: EffectContext): void {
        const { choice } = effect;
        if (choice.type !== 'resolved') {
            throw new Error(`Expected resolved choice, got ${choice?.type}`);
        }

        const selectedOption = effect.options.find(option => option.name === choice.value);
        if (!selectedOption) {
            console.warn(`Choice delegation: no option found matching selected value '${choice.value}'`);
            return;
        }

        controllers.players.messageAll(new ChoiceDelegationMessage(context.effectName, selectedOption.name));

        if (selectedOption.effects.length > 0) {
            controllers.effects.pushPendingEffect(selectedOption.effects, context);
            EffectQueueProcessor.processQueue(controllers);
        }
    }
}

export const choiceDelegationEffectHandler = new ChoiceDelegationEffectHandler();
