import { Controllers } from '../../controllers/controllers.js';
import { getRelativePlayer } from '../chooser-utils.js';
import { MoveCardsEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { removeCardFromZone } from '../card-zones.js';
import { MoveCardsMessage } from '../../messages/status/move-cards-message.js';
import { ShuffleMessage } from '../../messages/status/shuffle-message.js';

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
        const shuffledDecks = new Set<number>();
        for (const { instanceId, playerId } of source.cards) {
            const card = removeCardFromZone(controllers, source.location, playerId, instanceId);
            const owner = destination.player === undefined
                ? playerId
                : getRelativePlayer(destination.player, context.sourcePlayer);
            switch (destination.location) {
                case 'hand':
                    controllers.hand.addCards(owner, [ card ]);
                    break;
                case 'discard':
                    controllers.discard.discardCard(owner, card);
                    break;
                case 'deck':
                    if (destination.placement === 'bottom') {
                        controllers.deck.addCardToBottom(owner, card);
                    } else {
                        controllers.deck.addCard(owner, card);
                        if (destination.placement === 'shuffle') {
                            shuffledDecks.add(owner);
                        }
                    }
                    break;
            }
        }

        controllers.effects.setLastMovedCount(source.cards.length);
        controllers.players.messageAll(new MoveCardsMessage(context.effectName, source.cards.length, source.location, destination.location));
        for (const playerId of shuffledDecks) {
            controllers.deck.shuffle(playerId);
            controllers.players.messageAll(new ShuffleMessage(context.effectName, 'deck'));
        }
    }
}

export const moveCardsEffectHandler = new MoveCardsEffectHandler();
