import { EffectContext } from './effect-context.js';

/** The player meant by 'self' or 'opponent', relative to the player whose effect it is */
export function getRelativePlayer(player: 'self' | 'opponent', sourcePlayer: number): number {
    return player === 'self' ? sourcePlayer : 1 - sourcePlayer;
}

/** The player asked to make a selection, relative to the player whose effect needs it */
export function getChoosingPlayer(chooser: 'self' | 'opponent', context: EffectContext): number {
    return getRelativePlayer(chooser, context.sourcePlayer);
}
