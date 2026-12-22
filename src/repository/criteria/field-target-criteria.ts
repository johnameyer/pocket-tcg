import { EnergyRequirementType } from '../energy-types.js';
import { StatusCondition } from '../effect-types.js';
import { CreatureCardCriteria } from './card-criteria.js';

/**
 * Criteria specific to field cards (creatures on field).
 * Composes CreatureCardCriteria for card-level properties with field-specific state properties.
 * 
 * @example { cardCriteria: { stage: 0 }, hasDamage: true } // Basic creatures with damage
 * @example { cardCriteria: { isType: 'water' }, hasEnergy: { water: 2 } } // Water types with 2+ water energy
 * @example { hasDamage: true } // Any creature with damage
 * @example { hasTool: true } // Any creature with a tool attached
 * @example { hasStatusCondition: ['sleep'] } // Any creature that is asleep
 * @example { movedToActiveThisTurn: true } // Any creature that moved from the Bench to the Active Spot this turn
 */
export type FieldCriteria = {
    cardCriteria?: CreatureCardCriteria;
    hasDamage?: boolean;
    hasEnergy?: Partial<Record<EnergyRequirementType, number>>;
    hasTool?: boolean;
    hasStatusCondition?: StatusCondition[];
    /** Whether the creature moved from the Bench to the Active Spot this turn (retreat, switch effect or promotion) */
    movedToActiveThisTurn?: boolean;
};

/**
 * Represents criteria for targeting specific field cards or creatures.
 * Combines field location/position with creature criteria for flexible targeting.
 *
 * When used in **passive** `FieldTargetCriteria` (e.g. inside a `ModifierEffect`),
 * `player: 'self'` refers to the `sourcePlayer` of the `PassiveEffect` — the entity
 * that *owns* the passive effect, not the player who originally played the card.
 * This distinction matters for tools played on an opponent's creature or effects
 * registered via triggered abilities.
 * 
 * @example { player: 'opponent', location: 'field', position: 'active' } // Opponent's active creature
 * @example { player: 'self', location: 'field', fieldCriteria: { hasDamage: true } } // Own damaged creatures
 * @example { location: 'field', fieldCriteria: { cardCriteria: { stage: 0 } } } // Any basic creatures on field
 */
export type FieldTargetCriteria = {
    /** Player to match: resolved against `PassiveEffect.sourcePlayer` for passive effects */
    player?: 'self' | 'opponent';
    position?: 'active' | 'bench';
    location?: 'field' | 'hand' | 'deck';
    fieldCriteria?: FieldCriteria;
};
