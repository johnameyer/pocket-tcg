import { DefaultControllerKeys, DefaultControllers, SystemHandlerParams, ControllersProviders, UnwrapProviders, ValidatedProviders, STANDARD_STATES, TurnControllerProvider, PointsControllerProvider } from '@cards-ts/core';
import { GameParams } from '../game-params.js';
import { GameHandlerParams } from '../game-handler-params.js';
import { ResponseMessage } from '../messages/response-message.js';
import { CardRepository } from '../repository/card-repository.js';
import { FieldControllerProvider } from './field-controller.js';
import { CardRepositoryControllerProvider } from './card-repository-controller.js';
import { CardInstanceControllerProvider } from './card-instance-controller.js';
import { DeckControllerProvider } from './deck-controller.js';
import { HandControllerProvider } from './hand-controller.js';
import { TurnStateControllerProvider } from './turn-state-controller.js';
import { TurnCounterControllerProvider } from './turn-counter-controller.js';
import { SetupControllerProvider } from './setup-controller.js';
import { EnergyControllerProvider } from './energy-controller.js';
import { StatusEffectControllerProvider } from './status-effect-controller.js';
import { CoinFlipControllerProvider } from './coinflip-controller.js';
import { RandomControllerProvider } from './random-controller.js';
import { ToolControllerProvider } from './tool-controller.js';
import { DiscardControllerProvider } from './discard-controller.js';
import { EffectControllerProvider } from './effect-controller.js';
import { StadiumControllerProvider } from './stadium-controller.js';
import { KnockoutControllerProvider } from './knockout-controller.js';

type TypedDefaultControllers = DefaultControllers<GameParams, typeof STANDARD_STATES, ResponseMessage, GameHandlerParams & SystemHandlerParams>;

export const buildProviders = (cardRepository: CardRepository) => {
    const providers = {
        field: new FieldControllerProvider(),
        cardRepository: new CardRepositoryControllerProvider(cardRepository),
        turn: new TurnControllerProvider(),
        points: new PointsControllerProvider(),
        cardInstances: new CardInstanceControllerProvider(),
        deck: new DeckControllerProvider(),
        hand: new HandControllerProvider(),
        turnState: new TurnStateControllerProvider(),
        turnCounter: new TurnCounterControllerProvider(),
        setup: new SetupControllerProvider(),
        energy: new EnergyControllerProvider(),
        statusEffects: new StatusEffectControllerProvider(),
        coinFlip: new CoinFlipControllerProvider(),
        random: new RandomControllerProvider(),
        tools: new ToolControllerProvider(),
        discard: new DiscardControllerProvider(),
        effects: new EffectControllerProvider(),
        stadium: new StadiumControllerProvider(),
        knockouts: new KnockoutControllerProvider(),
    };
    return providers as Omit<ValidatedProviders<typeof providers & ControllersProviders<TypedDefaultControllers>>, DefaultControllerKeys> & {};
};

export type GameControllers = UnwrapProviders<ReturnType<typeof buildProviders>>;

export type Controllers = GameControllers & TypedDefaultControllers;
