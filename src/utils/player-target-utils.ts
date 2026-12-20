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
