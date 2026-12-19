import { Controllers } from '../../controllers/controllers.js';
import { RemoveFieldCardEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { CardRepository } from '../../repository/card-repository.js';
import { HandlerData } from '../../game-handler.js';
import { FieldTargetResolver } from '../target-resolvers/field-target-resolver.js';
import { RemoveFieldCardMessage } from '../../messages/status/remove-field-card-message.js';

/**
 * Handler for remove field card effects that remove field cards to deck, hand, or discard.
 * Always includes all attached tools and evolution stack.
 *
 * When destination is 'hand':
 *   - Each card in the evolution stack is returned as a creature GameCard to the owner's hand.
 *   - Attached energy is discarded.
 *   - Attached tools are discarded.
 *   - Passive effects tied to this field slot are cleared.
 *
 * When destination is 'deck':
 *   - Same as 'hand' but cards are shuffled into the deck instead.
 *
 * When destination is 'discard':
 *   - Same behaviour as a knockout discard.
 *
 * A removed Active with Benched cards behind it departs the same way a knocked out Active does:
 * its owner promotes a Benched card before it reaches its destination.
 */
export class RemoveFieldCardEffectHandler extends AbstractEffectHandler<RemoveFieldCardEffect> {
    /**
     * Get the resolution requirements for a remove field card effect.
     *
     * @param effect The remove field card effect to get resolution requirements for
     * @returns Array of resolution requirements
     */
    getResolutionRequirements(effect: RemoveFieldCardEffect): ResolutionRequirement[] {
        return [
            { targetProperty: 'target', target: effect.target, required: true },
        ];
    }

    /**
     * Optional validation method to check if a remove field card effect can be applied.
     *
     * @param handlerData Handler data view
     * @param effect The remove field card effect to validate
     * @param context Effect context
     * @returns True if the effect can be applied, false otherwise
     */
    canApply(handlerData: HandlerData, effect: RemoveFieldCardEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        // If there's no target, we can't apply the effect
        if (!effect.target) {
            return false;
        }

        // Use TargetResolver to check if the target is available
        return FieldTargetResolver.isTargetAvailable(effect.target, handlerData, context, cardRepository);
    }

    /**
     * Apply a fully resolved remove field card effect.
     * This is called after all targets have been resolved.
     *
     * @param controllers Game controllers
     * @param effect The remove field card effect to apply (with resolved targets)
     * @param context Effect context
     */
    apply(controllers: Controllers, effect: RemoveFieldCardEffect, context: EffectContext): void {
        if (effect.target.type !== 'resolved') {
            throw new Error(`Expected resolved target, got ${effect.target?.type || effect.target}`);
        }

        const targets = effect.target.targets;

        if (targets.length === 0) {
            throw new Error(`${context.effectName} resolved to no valid targets`);
        }

        // Furthest position first, so removing a Benched card doesn't shift the positions still to be removed
        const orderedTargets = [ ...targets ].sort((a, b) => b.fieldIndex - a.fieldIndex);

        for (const { playerId, fieldIndex } of orderedTargets) {
            const card = controllers.field.getCardByPosition(playerId, fieldIndex);
            if (!card) {
                continue;
            }

            controllers.field.removeFieldCard(playerId, fieldIndex, effect.destination);
            controllers.players.messageAll(new RemoveFieldCardMessage(context.effectName, card.data.name, effect.destination));
        }
    }
}

export const removeFieldCardEffectHandler = new RemoveFieldCardEffectHandler();
