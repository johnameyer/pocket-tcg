import { EffectContext } from './effect-context.js';

/** The player asked to make a selection, relative to the player whose effect needs it */
export function getChoosingPlayer(chooser: 'self' | 'opponent', context: EffectContext): number {
    return chooser === 'self' ? context.sourcePlayer : 1 - context.sourcePlayer;
}
