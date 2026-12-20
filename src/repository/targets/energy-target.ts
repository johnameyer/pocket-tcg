import { EnergyRequirementType } from '../energy-types.js';
import { EffectValue } from '../effect-value-types.js';
import { FieldTarget } from './field-target.js';

/**
 * Represents criteria for targeting energy.
 */
export type EnergyCriteria = {
    /** Specific energy types to target */
    energyTypes?: EnergyRequirementType[];
};

/**
 * Energy attached to the creature(s) picked by `fieldTarget`.
 * A choice field target (single-choice / multi-choice) prompts its own `chooser` for which creature.
 */
export type FieldEnergySource<TContextualRefs extends string = string> = {
    location: 'field';
    /** The field card(s) whose attached energy is targeted */
    fieldTarget: FieldTarget<TContextualRefs>;
};

/**
 * Energy sitting in a player's discard pile (no field creature involved).
 */
export type DiscardEnergySource = {
    location: 'discard';
    /** Whose discard pile */
    player: 'self' | 'opponent';
};

/**
 * Where an energy target takes its energy from.
 */
export type EnergySource<TContextualRefs extends string = string> = FieldEnergySource<TContextualRefs> | DiscardEnergySource;

/**
 * What every energy target selects from: `count` energy matching `criteria` from `source`.
 */
type EnergyTargetPool<TContextualRefs extends string = string> = {
    source: EnergySource<TContextualRefs>;
    /** Criteria for which energy types to target; omit for any type */
    criteria?: EnergyCriteria;
    /**
     * Number of energy to target; a fixed number or an EffectValue evaluated when the effect resolves
     * @example { type: 'count', countType: 'field', criteria: { player: 'self', location: 'field' } } // One energy per own creature in play
     */
    count: number | EffectValue;
};

/**
 * Takes `count` matching energy without anyone choosing, spreading across types.
 * Over several creatures (e.g. an all-matching field target) it takes from each in turn.
 * @example { type: 'fixed', source: { location: 'field', fieldTarget: { type: 'fixed', player: 'self', position: 'active' }}, count: 1 }
 */
export type FixedEnergyTarget<TContextualRefs extends string = string> = {
    type: 'fixed';
} & EnergyTargetPool<TContextualRefs>;

/**
 * Takes `count` matching energy from a single source; when that source holds 2+ matching
 * types (and `count` doesn't take everything) `chooser` picks which type to take.
 * Only valid for a single source (discard pile, or a field target picking one creature).
 * @example { type: 'single-choice', chooser: 'self', source: { location: 'discard', player: 'self' }, count: 1 }
 */
export type SingleChoiceEnergyTarget<TContextualRefs extends string = string> = {
    type: 'single-choice';
    chooser: 'self' | 'opponent';
} & EnergyTargetPool<TContextualRefs>;

/**
 * Takes `count` energy picked at random across all matching energy in `source`
 * (across every creature, when the field target matches several).
 * @example { type: 'random', source: { location: 'discard', player: 'self' }, count: 2 }
 */
export type RandomEnergyTarget<TContextualRefs extends string = string> = {
    type: 'random';
} & EnergyTargetPool<TContextualRefs>;

/**
 * Union type for all energy target types, discriminated by how the energy is selected.
 */
export type EnergyTarget<TContextualRefs extends string = string> =
    | FixedEnergyTarget<TContextualRefs>
    | SingleChoiceEnergyTarget<TContextualRefs>
    | RandomEnergyTarget<TContextualRefs>;
