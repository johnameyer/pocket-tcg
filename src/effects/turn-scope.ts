import type { TurnScope } from '../repository/card-types.js';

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
