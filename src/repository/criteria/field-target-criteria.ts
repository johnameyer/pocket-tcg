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
 */
export type FieldCriteria = {
    cardCriteria?: CreatureCardCriteria;
    hasDamage?: boolean;
    hasEnergy?: Partial<Record<EnergyRequirementType, number>>;
    hasTool?: boolean;
    hasStatusCondition?: StatusCondition[];
};

/**
 * Where a creature is on the field: the active spot (field index 0) or the bench (field index 1+).
 */
export type FieldPosition = 'active' | 'bench';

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
 * @example { isSource: true } // The creature with the ability ("this creature")
 * @example { isSource: true, position: 'bench' } // The creature with the ability, while it is on the bench
 */
export type FieldTargetCriteria = {
    /** Player to match: resolved against `PassiveEffect.sourcePlayer` for passive effects */
    player?: 'self' | 'opponent';
    position?: FieldPosition;
    /**
     * Only the creature the effect comes from: the creature with the ability (or holding the tool,
     * or using the attack) — "this creature" in card text.
     *
     * For passive effects this is bound to the field instance the effect was registered for, so it
     * follows the creature between the active spot and the bench and through evolution, and matches
     * nothing once the creature leaves play. Only ability and tool passives are registered for a
     * creature; passives from attacks, supporters, items and stadiums match no creature with it.
     *
     * Combine with `position` to match it only while it is on the bench / in the active spot. To make
     * a whole ability work only while its creature is in a position, use the ability's `requiredPosition`.
     */
    isSource?: true;
    location?: 'field' | 'hand' | 'deck';
    fieldCriteria?: FieldCriteria;
};
