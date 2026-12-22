import { Controllers } from '../controllers/controllers.js';
import { GameCard } from '../controllers/card-types.js';
import { CardLocation } from '../repository/targets/card-target.js';
import { CardArrival } from '../repository/effect-types.js';
import { ShuffledCards, ShuffleMessage } from '../messages/status/shuffle-message.js';

/*
 * The one path for cards changing zones among hands, decks and discard piles. Effects move cards with
 * `moveCards`, bring cards that are not from a deck into a zone with `createCards`, take a card out of a zone for somewhere that isn't one (onto the field) with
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
    for (const move of moves) {
        if (!hasRoomFor(controllers, move.toPlayer, arrival)) {
            continue;
        }
        const card = removeCardFromZone(controllers, move.location, move.playerId, move.instanceId);
        placeCard(controllers, card, move.toPlayer, arrival);
        moved.push(card);
    }
    shuffleArrivalDecks(controllers, moves.map(move => move.toPlayer), arrival, effectName);
    return moved;
}

/**
 * Brings new cards into a zone, one of each template, for a player. The cards are recorded as created, so
 * that they can be told apart from the cards the game started with. A card bound for a full hand is not made.
 *
 * @returns The cards that were made
 */
export function createCards(controllers: Controllers, templateIds: string[], toPlayer: number, arrival: CardArrival, effectName: string): GameCard[] {
    const created: GameCard[] = [];
    for (const templateId of templateIds) {
        if (!hasRoomFor(controllers, toPlayer, arrival)) {
            continue;
        }
        const card = controllers.cardInstances.createCard(toPlayer, templateId);
        placeCard(controllers, card, toPlayer, arrival);
        created.push(card);
    }
    shuffleArrivalDecks(controllers, [ toPlayer ], arrival, effectName);
    return created;
}

function hasRoomFor(controllers: Controllers, toPlayer: number, arrival: CardArrival): boolean {
    return arrival.location !== 'hand' || controllers.hand.hasRoom(toPlayer);
}

function placeCard(controllers: Controllers, card: GameCard, toPlayer: number, arrival: CardArrival): void {
    switch (arrival.location) {
        case 'hand':
            controllers.hand.addCards(toPlayer, [ card ]);
            break;
        case 'discard':
            controllers.discard.discardCard(toPlayer, card);
            break;
        case 'deck':
            if (arrival.placement === 'bottom') {
                controllers.deck.addCardToBottom(toPlayer, card);
            } else {
                controllers.deck.addCard(toPlayer, card);
            }
            break;
    }
}

function shuffleArrivalDecks(controllers: Controllers, toPlayers: number[], arrival: CardArrival, effectName: string): void {
    if (arrival.location === 'deck' && arrival.placement === 'shuffle') {
        for (const playerId of new Set(toPlayers)) {
            shuffleDeck(controllers, playerId, effectName, 'deck');
        }
    }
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
