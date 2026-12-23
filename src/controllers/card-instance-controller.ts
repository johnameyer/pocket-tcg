import { AbstractController, GenericControllerProvider } from '@cards-ts/core';
import { GameCard } from './card-types.js';
import { CardRepositoryController } from './card-repository-controller.js';

/**
 * A card that came into the game from an effect rather than from a deck list.
 */
export type CreatedCardRecord = {
    instanceId: string;
    templateId: string;
    /** The player the card was created for */
    playerId: number;
};

export type CardInstanceState = {
    /** The number the next card instance is given, whether it comes from a deck list or from an effect */
    nextInstanceId: number;
    /** Every card that has been created, wherever it has since gone */
    created: CreatedCardRecord[];
};

type CardInstanceDependencies = {
    cardRepository: CardRepositoryController;
};

export class CardInstanceControllerProvider implements GenericControllerProvider<CardInstanceState, CardInstanceDependencies, CardInstanceController> {
    controller(state: CardInstanceState, controllers: CardInstanceDependencies): CardInstanceController {
        return new CardInstanceController(state, controllers);
    }

    initialState(): CardInstanceState {
        return { nextInstanceId: 1, created: [] };
    }

    dependencies() {
        return { cardRepository: true } as const;
    }
}

/**
 * Handlers are told nothing here: a created card is hidden wherever any other card in that zone would be.
 */
export type CardInstanceHandlerData = Record<string, never>;

/**
 * The one place card instances come from. Cards in a deck list are minted with `mintCard`; cards that
 * effects bring into the game are minted with `createCard`, which also records them in the ledger so that
 * "every card in the game" can be stated as the deck lists plus what has been created.
 * The counter lives in state, so a rebuilt controller carries on from where the game was.
 */
export class CardInstanceController extends AbstractController<CardInstanceState, CardInstanceDependencies, CardInstanceHandlerData> {
    /** Mints a card of the template, as found in a deck list */
    mintCard(templateId: string): GameCard {
        const { type } = this.controllers.cardRepository.getCard(templateId);
        return { instanceId: `card-${this.state.nextInstanceId++}`, type, templateId };
    }

    /** Mints a card of the template that no deck list contained, and records it in the ledger */
    createCard(playerId: number, templateId: string): GameCard {
        const card = this.mintCard(templateId);
        this.state.created.push({ instanceId: card.instanceId, templateId, playerId });
        return card;
    }

    getCreatedCards(playerId: number): CreatedCardRecord[] {
        return this.state.created.filter(record => record.playerId === playerId);
    }

    getFor(_position: number): CardInstanceHandlerData {
        return {};
    }

    validate(): void {
        // No validation needed
    }
}
