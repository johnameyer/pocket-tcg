/**
 * Represents a player target for effects.
 */
export type PlayerTarget = 'self' | 'opponent' | 'both';

/**
 * Which players' fields a criteria matches, relative to the player whose effect it is.
 * `'either'` matches both players, and must be written out rather than left to omission.
 */
export type PlayerScope = 'self' | 'opponent' | 'either';
