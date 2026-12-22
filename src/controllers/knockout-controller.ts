import { GenericControllerProvider, GenericHandlerController, GlobalController, SystemHandlerParams } from '@cards-ts/core';
import { ResponseMessage } from '../messages/response-message.js';
import { GameHandlerParams } from '../game-handler-params.js';
import { CardRepository } from '../repository/card-repository.js';
import { DamageSource } from '../repository/damage-source-types.js';
import { KnockoutCountValue } from '../repository/effect-value-types.js';
import { getRelativePlayer } from '../utils/player-target-utils.js';
import { CardCriteriaFilter } from '../effects/filters/card-criteria-filter.js';
import { TurnCounterController, TurnCounterState } from './turn-counter-controller.js';

/** One creature that was knocked out, as it was at the time */
export type KnockoutRecord = {
    /** The field instance the creature occupied */
    instanceId: string;
    /** The creature card on top of its evolution stack when it was knocked out */
    templateId: string;
    /** The turn it was knocked out on (see TurnCounterController) */
    turnNumber: number;
    /** Where the damage that knocked it out came from */
    damageSource: DamageSource;
};

/** The knockouts of each player's creatures, in the order they happened. Public: knockouts are seen by everyone. */
export type KnockoutState = KnockoutRecord[][];

type KnockoutDependencies = {
    players: GenericHandlerController<ResponseMessage, GameHandlerParams & SystemHandlerParams>;
    turnCounter: TurnCounterController;
};

export class KnockoutControllerProvider implements GenericControllerProvider<KnockoutState, KnockoutDependencies, KnockoutController> {
    controller(state: KnockoutState, controllers: KnockoutDependencies): KnockoutController {
        return new KnockoutController(state, controllers);
    }

    initialState(controllers: KnockoutDependencies): KnockoutState {
        return new Array(controllers.players.count).fill(undefined)
            .map(() => []);
    }

    dependencies() {
        return { players: true, turnCounter: true } as const;
    }
}

/**
 * Remembers which creatures were knocked out and when, so cards can look back at the game's knockouts.
 * Every knockout is recorded through `recordKnockout`, called from the one place knockouts are processed.
 */
export class KnockoutController extends GlobalController<KnockoutState, KnockoutDependencies> {
    /**
     * Counts the knockouts a count value asks about. Works on the controller's state and on a handler's view alike.
     *
     * @param state The knockout records of every player
     * @param turnCounter Where the game is in its turns
     * @param currentPlayer The player whose turn it is
     * @param sourcePlayer The player whose effect is being evaluated
     */
    static count(
        state: KnockoutState,
        turnCounter: TurnCounterState,
        currentPlayer: number,
        sourcePlayer: number,
        value: KnockoutCountValue,
        cardRepository: CardRepository,
    ): number {
        const { window } = value;
        const inWindow = (record: KnockoutRecord): boolean => {
            switch (window.type) {
                case 'game':
                    return true;
                case 'this-turn':
                    return record.turnNumber === turnCounter.turnNumber;
                case 'last-turn':
                    return record.turnNumber === TurnCounterController.getLastTurnOf(turnCounter, getRelativePlayer(window.of, sourcePlayer), currentPlayer);
            }
        };
        const records = state[getRelativePlayer(value.player, sourcePlayer)]
            .filter(record => inWindow(record) && (value.damageSource === 'any' || record.damageSource === value.damageSource));
        const creatures = records.map(({ instanceId, templateId }) => ({ instanceId, templateId, type: 'creature' as const }));
        return CardCriteriaFilter.filter(creatures, value.criteria, cardRepository).length;
    }

    validate() {
        if (!Array.isArray(this.state)) {
            throw new Error('Knockout records must be an array of per-player records');
        }
    }

    /** Records that a player's creature was just knocked out, on the current turn */
    public recordKnockout(playerId: number, record: Omit<KnockoutRecord, 'turnNumber'>): void {
        this.state[playerId].push({ ...record, turnNumber: this.controllers.turnCounter.getTurnNumber() });
    }

    public count(value: KnockoutCountValue, sourcePlayer: number, currentPlayer: number, cardRepository: CardRepository): number {
        return KnockoutController.count(this.state, this.controllers.turnCounter.getState(), currentPlayer, sourcePlayer, value, cardRepository);
    }
}
