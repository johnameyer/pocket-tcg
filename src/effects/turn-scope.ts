import type { TurnPerspective, TurnScope } from '../repository/card-types.js';

/**
 * Checks whether a phase trigger (end of turn, start of turn, checkup) applies to the turn it is happening in.
 *
 * @param scope Whose turn the trigger activates on, relative to its owner
 * @param ownerPlayer The player the trigger belongs to
 * @param turnPlayer The player whose turn it is
 * @returns True if the trigger activates on this turn
 */
export function matchesTurnScope(scope: TurnScope, ownerPlayer: number, turnPlayer: number): boolean {
    switch (scope) {
        case 'own':
            return ownerPlayer === turnPlayer;
        case 'opponent':
            return ownerPlayer !== turnPlayer;
        case 'each':
            return true;
    }
}

/**
 * Resolves who a phase trigger's effects act as (the effect context's source player).
 *
 * @param perspective Whose perspective the trigger resolves from, defaulting to its owner
 * @param ownerPlayer The player the trigger belongs to
 * @param turnPlayer The player whose turn it is
 * @returns The player the effects resolve for
 */
export function resolveTurnPerspective(perspective: TurnPerspective = 'owner', ownerPlayer: number, turnPlayer: number): number {
    return perspective === 'turn-player' ? turnPlayer : ownerPlayer;
}
