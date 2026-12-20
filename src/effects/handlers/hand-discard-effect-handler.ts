import { Controllers } from '../../controllers/controllers.js';
import { HandDiscardEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../effect-handler.js';
import { getEffectValue } from '../effect-utils.js';
import { GameCard } from '../../controllers/card-types.js';
import { HandlerData } from '../../game-handler.js';
import { CardCriteriaFilter } from '../filters/card-criteria-filter.js';
import { CardRepository } from '../../repository/card-repository.js';
import { HandDiscardMessage } from '../../messages/status/hand-discard-message.js';

/**
 * Handler for hand discard effects that discard cards from a player's hand.
 */
export class HandDiscardEffectHandler extends AbstractEffectHandler<HandDiscardEffect> {
    getResolutionRequirements(_effect: HandDiscardEffect): ResolutionRequirement[] {
        return [];
    }

    /** Returns false when the player has no eligible cards to discard, blocking TRY_THEN gating. */
    canApply(handlerData: HandlerData, effect: HandDiscardEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        if (effect.target === 'both') {
            return true; 
        }
        if (effect.target === 'self') {
            const eligible = CardCriteriaFilter.filter(handlerData.hand.hand, effect.criteria, cardRepository);
            return eligible.length > 0;
        }
        // opponent — criteria filtering not applied (no access to opponent hand cards here)
        return handlerData.hand.sizes[1 - context.sourcePlayer] > 0;
    }
    
    /**
     * Apply a hand discard effect.
     * When the player has more cards than they must discard, a PendingCardSelection
     * is set so the player can choose which cards to discard.
     * 
     * @param controllers Game controllers
     * @param effect The hand discard effect to apply
     * @param context Effect context
     */
    apply(controllers: Controllers, effect: HandDiscardEffect, context: EffectContext): void {
        if (effect.target === 'both') {
            this.discardCards(controllers, effect, context, 0);
            this.discardCards(controllers, effect, context, 1);
        } else {
            const playerId = effect.target === 'self' ? context.sourcePlayer : 1 - context.sourcePlayer;
            const hand = controllers.hand.getHand(playerId);
            const eligibleCards = effect.target === 'self' && effect.criteria
                ? CardCriteriaFilter.filter(hand, effect.criteria, controllers.cardRepository.cardRepository)
                : [ ...hand ];
            const discardAmount = getEffectValue(effect.amount, controllers, context);
            const actualDiscardAmount = Math.min(discardAmount, eligibleCards.length);

            if (eligibleCards.length === 0) {
                controllers.players.messageAll(new HandDiscardMessage(context.effectName, { type: 'nothing-eligible' }));
                return;
            }

            if (actualDiscardAmount >= eligibleCards.length) {
                this.removeSelectedCards(controllers, effect, context, playerId, eligibleCards.slice(0, actualDiscardAmount));
            } else {
                /*
                 * TODO: This still can't migrate to the declarative CardTarget requirement path
                 * (MultiChoiceCardTarget now exists and would otherwise fit). The blocker is
                 * `actualDiscardAmount`: it depends on `getEffectValue(effect.amount, controllers,
                 * context)` and the live hand size, both only available via `controllers`/
                 * `handlerData` - but `EffectHandler.getResolutionRequirements(effect)` only ever
                 * receives the bare `effect` object (see effect-handler-interface.ts), so a
                 * MultiChoiceCardTarget's `count` can't be computed there. Migrating would require
                 * either widening getResolutionRequirements()'s signature to accept controllers/
                 * handlerData (a change affecting every handler) or adding some other lazy-count
                 * mechanism for MultiChoiceCardTarget.count - neither exists today, and no other
                 * MultiChoice* target in the codebase sets `count` dynamically (it's always a
                 * static number written on the target itself). Left manual until one of those
                 * lands.
                 */
                controllers.turnState.setPendingSelection({
                    selectionType: 'card',
                    effect,
                    originalContext: context,
                    continuationEffects: context.selectionContinuationEffects,
                    playerId,
                    location: 'hand',
                    ownerId: playerId,
                    count: actualDiscardAmount,
                    minCount: actualDiscardAmount,
                    maxCount: actualDiscardAmount,
                    availableCards: eligibleCards,
                    prompt: `Select ${actualDiscardAmount} card${actualDiscardAmount !== 1 ? 's' : ''} to discard:`,
                });
            }
        }
    }

    /**
     * Resume the discard after the player has selected which cards to discard.
     * 
     * @param controllers Game controllers
     * @param effect The hand discard effect
     * @param selectedCards The cards selected by the player to discard
     * @param context Effect context
     */
    resumeWithCardSelection(controllers: Controllers, effect: HandDiscardEffect, selectedCards: GameCard[], context: EffectContext): void {
        const playerId = effect.target === 'self' ? context.sourcePlayer : 1 - context.sourcePlayer;
        this.removeSelectedCards(controllers, effect, context, playerId, selectedCards);
    }

    /**
     * Discard cards from a player's hand without player input (auto-select first N cards).
     */
    private discardCards(controllers: Controllers, effect: HandDiscardEffect, context: EffectContext, playerId: number): void {
        const discardAmount = getEffectValue(effect.amount, controllers, context);
        const hand = controllers.hand.getHand(playerId);

        if (hand.length === 0) {
            controllers.players.messageAll(new HandDiscardMessage(context.effectName, { type: 'empty-hand', playerId }));
            return;
        }

        const actualDiscardAmount = Math.min(discardAmount, hand.length);
        const cardsToDiscard = hand.slice(0, actualDiscardAmount);
        this.removeSelectedCards(controllers, effect, context, playerId, cardsToDiscard);
    }

    /**
     * Remove specific cards from a player's hand and send them to the discard pile or deck.
     */
    private removeSelectedCards(controllers: Controllers, effect: HandDiscardEffect, context: EffectContext, playerId: number, cardsToDiscard: GameCard[]): void {
        const count = cardsToDiscard.length;

        if (effect.shuffleIntoDeck) {
            // Remove from hand and shuffle into deck
            controllers.hand.removeCards(playerId, cardsToDiscard);
            for (const card of cardsToDiscard) {
                controllers.deck.addCard(playerId, card);
            }
            controllers.deck.shuffle(playerId);
            controllers.players.messageAll(new HandDiscardMessage(context.effectName, { type: 'shuffled', count }));
        } else {
            controllers.hand.removeCards(playerId, cardsToDiscard);
            controllers.discard.discardCards(playerId, cardsToDiscard);
            controllers.players.messageAll(new HandDiscardMessage(context.effectName, { type: 'discarded', count }));
        }
    }
}

export const handDiscardEffectHandler = new HandDiscardEffectHandler();
