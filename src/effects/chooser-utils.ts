import { getRelativePlayer } from '../utils/player-target-utils.js';
import { EffectContext } from './effect-context.js';

/** The player asked to make a selection, relative to the player whose effect needs it */
export function getChoosingPlayer(chooser: 'self' | 'opponent', context: EffectContext): number {
    return getRelativePlayer(chooser, context.sourcePlayer);
}
