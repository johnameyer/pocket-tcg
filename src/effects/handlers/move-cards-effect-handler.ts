import { Controllers } from '../../controllers/controllers.js';
import { getRelativePlayer } from '../../utils/player-target-utils.js';
import { MoveCardsEffect } from '../../repository/effect-types.js';
import { EffectContext, EffectOutcome } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { createCards, moveCards } from '../card-zones.js';
import { MoveCardsMessage } from '../../messages/status/move-cards-message.js';
import { CreateCardsMessage } from '../../messages/status/create-cards-message.js';

/**
 * Handler for effects that move cards between a player's hand, deck and discard pile.
 * The source resolves through the generic requirement pipeline, so a choice prompts the chooser
 * and a random or fixed source is picked before apply() runs. A source that creates cards has nothing to resolve.
 */
export class MoveCardsEffectHandler extends AbstractEffectHandler<MoveCardsEffect> {
    getResolutionRequirements(effect: MoveCardsEffect): ResolutionRequirement[] {
        if (effect.source.type === 'create') {
            return [];
        }
        return [{ targetProperty: 'source', target: effect.source, required: true }];
    }

    apply(controllers: Controllers, effect: MoveCardsEffect, context: EffectContext): EffectOutcome {
        const { source, destination } = effect;
        if (source.type === 'create') {
            // Created cards are the effect owner's unless the destination names the other player
            const toPlayer = getRelativePlayer(destination.player ?? 'self', context.sourcePlayer);
            const created = createCards(controllers, source.templateIds, toPlayer, destination, context.effectName);
            controllers.players.messageAll(new CreateCardsMessage(context.effectName, created.length, destination.location));
            return { movedCount: created.length };
        }
        if (source.type !== 'resolved') {
            throw new Error(`Expected resolved source, got ${source.type}`);
        }

        const moves = source.cards.map(({ instanceId, playerId }) => ({
            location: source.location,
            playerId,
            instanceId,
            // Without a player, each card goes back to the zone of the player it was taken from
            toPlayer: destination.player === undefined ? playerId : getRelativePlayer(destination.player, context.sourcePlayer),
        }));
        const moved = moveCards(controllers, moves, destination, context.effectName);

        controllers.players.messageAll(new MoveCardsMessage(context.effectName, moved.length, source.location, destination.location));
        return { movedCount: moved.length };
    }
}

export const moveCardsEffectHandler = new MoveCardsEffectHandler();
