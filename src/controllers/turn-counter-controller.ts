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
    /** Players take one turn each per round, so a round is `playerCount` consecutive turns */
    static getRound(turnCounterState: TurnCounterState): number {
        return Math.floor(turnCounterState.turnNumber / turnCounterState.playerCount);
    }
    
    /** Whether it is the opening turn of the game, which belongs to the player going first */
    static isOpeningTurn(turnCounterState: TurnCounterState): boolean {
        return turnCounterState.turnNumber === 0;
    }
    
    /** Whether it is the given player's own first turn, which every player takes during the first round */
    static isFirstTurnOf(turnCounterState: TurnCounterState, playerId: number, currentPlayer: number): boolean {
        return playerId === currentPlayer && TurnCounterController.getRound(turnCounterState) === 0;
    }
    
    validate() {
        // No validation needed
    }
    
    public getTurnNumber(): number {
        return this.state.turnNumber;
    }
    
    public isOpeningTurn(): boolean {
        return TurnCounterController.isOpeningTurn(this.state);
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
