import { PlayerScope } from '../repository/targets/player-target.js';

/**
 * Utility functions for resolving player targets and checking player-based effects.
 */

/**
 * The player meant by 'self' or 'opponent', relative to the player whose effect it is.
 *
 * @param player The relative player ('self' or 'opponent')
 * @param sourcePlayer The player ID that the effect originates from
 * @returns The absolute player ID
 */
export function getRelativePlayer(player: 'self' | 'opponent', sourcePlayer: number): number {
    return player === 'self' ? sourcePlayer : 1 - sourcePlayer;
}

/**
 * Checks if a player matches a player target specification.
 *
 * @param playerId The player ID to check
 * @param target The target specification ('self', 'opponent', or 'both')
 * @param sourcePlayer The player ID that the effect originates from
 * @returns True if the player matches the target specification
 */
export function matchesPlayerTarget(
    playerId: number,
    target: 'self' | 'opponent' | 'both',
    sourcePlayer: number,
): boolean {
    if (target === 'both') {
        return true;
    }

    return playerId === getRelativePlayer(target, sourcePlayer);
}

/**
 * Checks if a player is within a scope, which is the single place `'either'` is interpreted.
 *
 * @param playerId The player ID to check
 * @param scope The scope ('self', 'opponent' or 'either')
 * @param sourcePlayer The player ID that the effect originates from
 */
export function matchesPlayerScope(playerId: number, scope: PlayerScope, sourcePlayer: number): boolean {
    return scope === 'either' || playerId === getRelativePlayer(scope, sourcePlayer);
}

/**
 * The players within a scope, the source player first.
 *
 * @param scope The scope ('self', 'opponent' or 'either')
 * @param sourcePlayer The player ID that the effect originates from
 */
export function getPlayersInScope(scope: PlayerScope, sourcePlayer: number): number[] {
    return [ sourcePlayer, getRelativePlayer('opponent', sourcePlayer) ].filter(playerId => matchesPlayerScope(playerId, scope, sourcePlayer));
}
