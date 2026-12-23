/**
 * Name filter for matching card names.
 * Matching is exact (for lists) or substring (for `contains`), and always case-sensitive.
 *
 * @example ['Magneton', 'Heliolisk'] // Exactly one of these names
 * @example { contains: 'Team Rocket' } // Names containing 'Team Rocket' anywhere
 */
export type NameFilter =
    | string[]
    | { contains: string };
