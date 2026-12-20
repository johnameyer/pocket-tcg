import { GenericControllerProvider, GenericHandlerController, GlobalController, ParamsController, SystemHandlerParams } from '@cards-ts/core';
import { GameParams } from '../game-params.js';
import { ResponseMessage } from '../messages/response-message.js';
import { GameHandlerParams } from '../game-handler-params.js';

export type TurnCounterState = {
    turnNumber: number;
    /** Players take turns in order, so the first round of turns spans this many turns */
    playerCount: number;
};

type TurnCounterDependencies = {
    params: ParamsController<GameParams>;
    players: GenericHandlerController<ResponseMessage, GameHandlerParams & SystemHandlerParams>;
};

export class TurnCounterControllerProvider implements GenericControllerProvider<TurnCounterState, TurnCounterDependencies, TurnCounterController> {
    controller(state: TurnCounterState, controllers: TurnCounterDependencies): TurnCounterController {
        return new TurnCounterController(state, controllers);
    }
    
    initialState(controllers: TurnCounterDependencies): TurnCounterState {
        return {
            turnNumber: 0,
            playerCount: controllers.players.count,
        };
    }
    
    dependencies() {
        return { params: true, players: true } as const;
    }
}

export class TurnCounterController extends GlobalController<TurnCounterState, TurnCounterDependencies> {
    /** Whether it is the very first turn of the game, taken by the player going first */
    static isFirstTurnOfGame(turnCounterState: TurnCounterState): boolean {
        return turnCounterState.turnNumber === 0;
    }
    
    /**
     * Whether it is the given player's own first turn: players take turns in order, so each has
     * their first turn during the first round, whether they went first or not.
     */
    static isFirstTurnOf(turnCounterState: TurnCounterState, playerId: number, currentPlayer: number): boolean {
        return playerId === currentPlayer && turnCounterState.turnNumber < turnCounterState.playerCount;
    }
    
    validate() {
        // No validation needed
    }
    
    public getTurnNumber(): number {
        return this.state.turnNumber;
    }
    
    public isFirstTurnOfGame(): boolean {
        return TurnCounterController.isFirstTurnOfGame(this.state);
    }
    
    public isFirstTurnOf(playerId: number, currentPlayer: number): boolean {
        return TurnCounterController.isFirstTurnOf(this.state, playerId, currentPlayer);
    }
    
    public advanceTurn(): void {
        this.state.turnNumber++;
    }
    
    public isMaxTurnsReached(): boolean {
        const params = this.controllers.params.get();
        const maxTurns = params.maxTurns;
        return this.state.turnNumber >= maxTurns;
    }
}
