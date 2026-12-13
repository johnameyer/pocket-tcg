import { registerPassiveAbility } from '../passive-ability.js';
import { Controllers } from '../../controllers/controllers.js';
import { PullToBenchEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { CardCriteriaFilter } from '../filters/card-criteria-filter.js';
import { HandlerData } from '../../game-handler.js';
import { CardRepository } from '../../repository/card-repository.js';
import { getCountFromView, resolveCount } from '../effect-utils.js';

export class PullToBenchEffectHandler extends AbstractEffectHandler<PullToBenchEffect> {
    getResolutionRequirements(_effect: PullToBenchEffect): ResolutionRequirement[] {
        return [];
    }

    /**
     * Needs bench space and something to place; a count the view can't evaluate (e.g. a coin flip) is taken as 1.
     */
    canApply(handlerData: HandlerData, effect: PullToBenchEffect, context: EffectContext, cardRepository: CardRepository): boolean {
        const { field } = handlerData;
        return field.creatures[0]?.length < 4
            && getCountFromView(effect.count, handlerData, cardRepository, context.sourcePlayer) > 0;
    }

    apply(controllers: Controllers, effect: PullToBenchEffect, context: EffectContext): void {
        const playerId = context.sourcePlayer;
        const deck = controllers.deck.getDeck(playerId);
        const cardRepository = controllers.cardRepository.cardRepository;

        const count = resolveCount(effect.count, controllers, context);
        const criteria = { cardType: 'creature' as const, ...effect.criteria };
        const matching = CardCriteriaFilter.filter(deck, criteria, cardRepository);

        if (matching.length === 0) {
            return;
        }

        const shuffled = [ ...matching ].sort(() => Math.random() - 0.5);
        const toPlace = shuffled.slice(0, count);

        for (const card of toPlace) {
            const deckIndex = deck.indexOf(card);
            if (deckIndex === -1) {
                continue;
            }

            const placed = controllers.field.addToBench(playerId, card.templateId, card.instanceId);
            if (placed) {
                deck.splice(deckIndex, 1);
                registerPassiveAbility(controllers, playerId, controllers.field.getCards(playerId).length - 1);
            }
        }
    }
}

export const pullToBenchEffectHandler = new PullToBenchEffectHandler();
