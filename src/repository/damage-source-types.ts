/**
 * What dealt damage to a creature:
 *  - `attack`: an attack (including the damage effects it carries) of the opponent's creature
 *  - `self`: an attack of the creature's own player, such as recoil or damage to their own bench
 *  - `status`: a status condition (poison and burn at checkup, confusion's self-damage)
 *  - `effect`: any other effect: abilities, items, tools and their triggers, moved damage
 */
export type DamageSource = 'attack' | 'self' | 'status' | 'effect';
