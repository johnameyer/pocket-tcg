import { Controllers } from '../../controllers/controllers.js';
import { getRelativePlayer } from '../../utils/player-target-utils.js';
import { MoveCardsEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { moveCards } from '../card-zones.js';
import { MoveCardsMessage } from '../../messages/status/move-cards-message.js';

/**
 * Handler for effects that move cards between a player's hand, deck and discard pile.
 * The source resolves through the generic requirement pipeline, so a choice prompts the chooser
 * and a random or fixed source is picked before apply() runs.
 */
export class MoveCardsEffectHandler extends AbstractEffectHandler<MoveCardsEffect> {
    getResolutionRequirements(effect: MoveCardsEffect): ResolutionRequirement[] {
        return [{ targetProperty: 'source', target: effect.source, required: true }];
    }

    apply(controllers: Controllers, effect: MoveCardsEffect, context: EffectContext): void {
        const source = effect.source;
        if (source.type !== 'resolved') {
            throw new Error(`Expected resolved source, got ${source.type}`);
        }

        const { destination } = effect;
        const moves = source.cards.map(({ instanceId, playerId }) => ({
            location: source.location,
            playerId,
            instanceId,
            // Without a player, each card goes back to the zone of the player it was taken from
            toPlayer: destination.player === undefined ? playerId : getRelativePlayer(destination.player, context.sourcePlayer),
        }));
        const moved = moveCards(controllers, moves, destination, context.effectName);

        controllers.effects.setLastMovedCount(moved.length);
        controllers.players.messageAll(new MoveCardsMessage(context.effectName, moved.length, source.location, destination.location));
    }
}

export const moveCardsEffectHandler = new MoveCardsEffectHandler();
