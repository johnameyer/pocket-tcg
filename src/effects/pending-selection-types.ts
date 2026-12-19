import { EnergyRequirementType } from '../repository/energy-types.js';
import { ExecutableEffect } from '../repository/effect-types.js';
import { CardLocation } from '../repository/targets/card-target.js';
import { GameCard } from '../controllers/card-types.js';
import { EffectContext } from './effect-context.js';
import { TargetOption } from './target-resolvers/field-target-resolver.js';
import { EnergyOption } from './target-resolvers/energy-target-resolver.js';

/**
 * Represents the different types of selections that can be pending.
 */
export type SelectionType =
    | 'field' // Select one or more cards on the field
    | 'energy' // Select energy to discard/move
    | 'card' // Select cards from a location (hand, deck, discard)
    | 'choice'; // Select from a list of named choices

/**
 * Base type for all pending selections.
 */
export type BasePendingSelection = {
    /** The type of selection required */
    selectionType: SelectionType;
    /** The effect that requires this selection */
    effect: ExecutableEffect;
    /** The original context in which the effect was triggered */
    originalContext: EffectContext;
    /** The player who makes the selection */
    playerId: number;
    /** Effects that should resume after the current selection chain resolves */
    continuationEffects?: ExecutableEffect[];
    /** A human-readable prompt for the selection */
    prompt?: string;
};

/**
 * Selections built by the generic ResolutionRequirement pipeline (see effect-applier.ts's
 * `resolveFrom`), which always resume through that same pipeline.
 */
type RequirementPendingSelection = {
    /**
     * Index into the owning handler's getResolutionRequirements() array that this selection
     * is resolving. EffectApplier resumes by writing the selection into that requirement's
     * targetProperty and continuing the generic resolution loop from the next requirement
     * (handling any `dependsOn`/`filter` on it).
     */
    resolutionIndex: number;
};

/**
 * Selections that may be built either by the generic ResolutionRequirement pipeline (resolutionIndex
 * set) or by hand inside a handler (e.g. hand-discard), which then resumes via the handler itself.
 */
type OptionalRequirementPendingSelection = {
    /**
     * Index into the owning handler's getResolutionRequirements() array that this selection
     * is resolving. EffectApplier resumes by writing the selection into that requirement's
     * targetProperty and continuing the generic resolution loop from the next requirement
     * (handling any `dependsOn`/`filter` on it).
     */
    resolutionIndex?: number;
};

/**
 * Pending selection for target(s) on the field.
 */
export type PendingFieldSelection = BasePendingSelection & RequirementPendingSelection & {
    selectionType: 'field';
    /** Number of targets to select */
    count: number;
    /** Minimum number of targets (defaults to count) */
    minTargets?: number;
    /** Maximum number of targets (defaults to count) */
    maxTargets?: number;
    /** The field positions available for selection, pre-computed at selection creation time */
    availableTargets: TargetOption[];
    /** When true, the same option may be selected more than once (a multiset selection) */
    allowRepeats?: boolean;
};

/**
 * Pending selection for energy to discard or move.
 */
export type PendingEnergySelection = BasePendingSelection & RequirementPendingSelection & {
    selectionType: 'energy';
    /** Number of energy target creatures to select */
    count: number;
    /** Minimum number of energy (defaults to count) */
    minCount?: number;
    /** Maximum number of energy (defaults to count) */
    maxCount?: number;
    /** Optional: restrict to specific energy types */
    allowedTypes?: EnergyRequirementType[];
    /** The energy options available for selection, pre-computed at selection creation time */
    availableEnergy: EnergyOption[];
};

/**
 * Pending selection for cards from a specific location.
 */
export type PendingCardSelection = BasePendingSelection & OptionalRequirementPendingSelection & {
    selectionType: 'card';
    /** Location of the cards to select from */
    location: CardLocation;
    /** The player whose cards these are, which can differ from the chooser (`playerId`) */
    ownerId: number;
    /** Number of cards to select; the most that may be selected */
    count: number;
    /** Fewest cards that may be selected */
    minCount: number;
    /** Most cards that may be selected */
    maxCount: number;
    /** Optional: filter by card type */
    cardType?: 'creature' | 'item' | 'supporter' | 'tool';
    /** The cards available for selection, including their templateIds for display */
    availableCards: GameCard[];
};

/**
 * Pending selection from a list of named choices. Like PendingFieldSelection/
 * PendingEnergySelection/PendingCardSelection, this can be built by the generic
 * ResolutionRequirement pipeline (see `ChoiceTarget`/`ChoiceTargetResolver`/
 * `effect-applier.ts`'s `resolveFrom`) when a handler declares a `ChoiceTarget` requirement -
 * e.g. choice-delegation-effect-handler.ts.
 */
export type PendingChoiceSelection = BasePendingSelection & OptionalRequirementPendingSelection & {
    selectionType: 'choice';
    /** The available choices */
    choices: Array<{ name: string; value: string }>;
    /** Number of choices to select */
    count: number;
    /** Minimum number of choices (defaults to count) */
    minCount?: number;
    /** Maximum number of choices (defaults to count) */
    maxCount?: number;
};

/**
 * Union type representing all possible pending selections.
 */
export type PendingSelection = 
    | PendingFieldSelection
    | PendingEnergySelection
    | PendingCardSelection
    | PendingChoiceSelection;

/**
 * Type guard functions for pending selection types
 */
export function isPendingFieldSelection(selection: PendingSelection): selection is PendingFieldSelection {
    return selection.selectionType === 'field';
}

export function isPendingEnergySelection(selection: PendingSelection): selection is PendingEnergySelection {
    return selection.selectionType === 'energy';
}

export function isPendingCardSelection(selection: PendingSelection): selection is PendingCardSelection {
    return selection.selectionType === 'card';
}

export function isPendingChoiceSelection(selection: PendingSelection): selection is PendingChoiceSelection {
    return selection.selectionType === 'choice';
}
