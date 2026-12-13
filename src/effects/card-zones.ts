import { Controllers } from '../controllers/controllers.js';
import { GameCard } from '../controllers/card-types.js';
import { CardLocation } from '../repository/targets/card-target.js';

/**
 * Takes a card out of a player's hand, deck or discard pile; the caller decides where it goes.
 */
export function removeCardFromZone(controllers: Controllers, location: CardLocation, playerId: number, instanceId: string): GameCard {
    switch (location) {
        case 'hand': {
            const card = controllers.hand.getHand(playerId).find(handCard => handCard.instanceId === instanceId)!;
            controllers.hand.removeCards(playerId, [ card ]);
            return card;
        }
        case 'deck': {
            const card = controllers.deck.getDeck(playerId).find(deckCard => deckCard.instanceId === instanceId)!;
            controllers.deck.removeCards(playerId, [ card ]);
            return card;
        }
        case 'discard': {
            const card = controllers.discard.getDiscardPile(playerId).find(discardCard => discardCard.instanceId === instanceId)!;
            controllers.discard.removeCards(playerId, [ card ]);
            return card;
        }
    }
}
