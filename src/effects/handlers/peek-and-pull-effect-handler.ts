import { Controllers } from '../../controllers/controllers.js';
import { PeekAndPullEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { CardCriteriaFilter } from '../filters/card-criteria-filter.js';
import { HandlerData } from '../../game-handler.js';
import { PeekAndPullMessage } from '../../messages/status/peek-and-pull-message.js';
import { ShuffleMessage } from '../../messages/status/shuffle-message.js';
import { CardRepository } from '../../repository/card-repository.js';
import { getCountFromView, resolveCount } from '../effect-utils.js';

export class PeekAndPullEffectHandler extends AbstractEffectHandler<PeekAndPullEffect> {
    getResolutionRequirements(_effect: PeekAndPullEffect): ResolutionRequirement[] {
        return [];
    }

    /**
     * Needs cards in the deck and something to look at; a count the view can't evaluate (e.g. a coin flip) is taken as 1.
     */
    canApply(handlerData: HandlerData, effect: PeekAndPullEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        return handlerData.deck.sizes[context.sourcePlayer] > 0
            && getCountFromView(effect.n, handlerData, cardRepository, context.sourcePlayer) > 0;
    }

    apply(controllers: Controllers, effect: PeekAndPullEffect, context: EffectContext): void {
        const n = resolveCount(effect.n, controllers, context);
        if (n === 0) {
            // Looking at no cards leaves the deck untouched
            return;
        }

        const playerId = context.sourcePlayer;
        const deck = controllers.deck.getDeck(playerId);
        const topCards = deck.slice(-n);

        const cardRepository = controllers.cardRepository.cardRepository;
        const matching = CardCriteriaFilter.filter(topCards, effect.criteria, cardRepository);

        if (matching.length === 0) {
            controllers.players.messageAll(new PeekAndPullMessage(context.effectName, { type: 'none-matching', lookedAt: n }));
        } else {
            for (const card of matching) {
                const idx = deck.findIndex(c => c.instanceId === card.instanceId);
                if (idx >= 0) {
                    deck.splice(idx, 1);
                    controllers.hand.getHand(playerId).push(card);
                }
            }
            controllers.players.messageAll(new PeekAndPullMessage(context.effectName, { type: 'pulled', count: matching.length }));
        }

        controllers.deck.shuffle(playerId);
        controllers.players.messageAll(new ShuffleMessage(context.effectName, 'deck'));
    }
}

export const peekAndPullEffectHandler = new PeekAndPullEffectHandler();
