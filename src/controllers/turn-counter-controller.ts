import { GenericControllerProvider, GlobalController, ParamsController } from '@cards-ts/core';
import { GameParams } from '../game-params.js';

export type TurnCounterState = {
    turnNumber: number;
};

type TurnCounterDependencies = {
    params: ParamsController<GameParams>;
};

export class TurnCounterControllerProvider implements GenericControllerProvider<TurnCounterState, TurnCounterDependencies, TurnCounterController> {
    controller(state: TurnCounterState, controllers: TurnCounterDependencies): TurnCounterController {
        return new TurnCounterController(state, controllers);
    }
    
    initialState(): TurnCounterState {
        return {
            turnNumber: 0,
        };
    }
    
    dependencies() {
        return { params: true } as const;
    }
}

export class TurnCounterController extends GlobalController<TurnCounterState, TurnCounterDependencies> {
    validate() {
        // No validation needed
    }
    
    public getTurnNumber(): number {
        return this.state.turnNumber;
    }
    
    /**
     * Whether it is the given player's own first turn: players take turns in order, so each has
     * their first turn during the first round, whether they went first or not.
     */
    public isFirstTurnOf(playerId: number, currentPlayer: number, playerCount: number): boolean {
        return playerId === currentPlayer && this.state.turnNumber < playerCount;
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
