import { Controllers } from '../controllers/controllers.js';
import { GameCard } from '../controllers/card-types.js';
import { CardLocation } from '../repository/targets/card-target.js';
import { CardArrival } from '../repository/effect-types.js';
import { ShuffledCards, ShuffleMessage } from '../messages/status/shuffle-message.js';

/*
 * The one path for cards changing zones among hands, decks and discard piles. Effects move cards with
 * `moveCards`, take a card out of a zone for somewhere that isn't one (onto the field) with
 * `removeCardFromZone`, and shuffle a deck with `shuffleDeck`.
 */

/**
 * A card to move: where it is now and whose zone it goes to.
 */
export type CardMove = {
    location: CardLocation;
    playerId: number;
    instanceId: string;
    toPlayer: number;
};

/**
 * Moves cards to a zone. A card bound for a full hand stays where it is, as when drawing. A deck the cards
 * are shuffled into is shuffled once, after they have all arrived.
 *
 * @returns The cards that moved
 */
export function moveCards(controllers: Controllers, moves: CardMove[], arrival: CardArrival, effectName: string): GameCard[] {
    const moved: GameCard[] = [];
    const decksToShuffle = new Set<number>();
    for (const move of moves) {
        if (arrival.location === 'hand' && !controllers.hand.hasRoom(move.toPlayer)) {
            continue;
        }
        const card = removeCardFromZone(controllers, move.location, move.playerId, move.instanceId);
        switch (arrival.location) {
            case 'hand':
                controllers.hand.addCards(move.toPlayer, [ card ]);
                break;
            case 'discard':
                controllers.discard.discardCard(move.toPlayer, card);
                break;
            case 'deck':
                if (arrival.placement === 'bottom') {
                    controllers.deck.addCardToBottom(move.toPlayer, card);
                } else {
                    controllers.deck.addCard(move.toPlayer, card);
                }
                if (arrival.placement === 'shuffle') {
                    decksToShuffle.add(move.toPlayer);
                }
                break;
        }
        moved.push(card);
    }
    for (const playerId of decksToShuffle) {
        shuffleDeck(controllers, playerId, effectName, 'deck');
    }
    return moved;
}

/**
 * Takes a card out of a player's hand, deck or discard pile for somewhere that isn't one of those zones,
 * such as onto the field.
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

/**
 * Shuffles a player's deck, telling the players what was shuffled.
 */
export function shuffleDeck(controllers: Controllers, playerId: number, effectName: string, shuffled: ShuffledCards): void {
    controllers.deck.shuffle(playerId);
    controllers.players.messageAll(new ShuffleMessage(effectName, shuffled));
}
