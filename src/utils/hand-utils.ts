import { HandlerData } from '../game-handler.js';

/**
 * Whether a player's hand can take another card, as far as a handler's view of the game can tell.
 * An effect that would only put cards into a hand has nothing to do when this is false.
 */
export const handHasRoom = (handlerData: HandlerData, playerId: number): boolean => handlerData.hand.sizes[playerId] < handlerData.hand.maxSize;
