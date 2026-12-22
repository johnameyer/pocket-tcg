import { FieldTargetCriteria } from '../criteria/field-target-criteria.js';
import { EffectValue } from '../effect-value-types.js';

export { FieldTargetCriteria };

/**
 * Represents a fixed target that doesn't require selection.
 */
export type FixedFieldTarget = {
    type: 'fixed';
    player: 'self' | 'opponent';
    position: 'active' | 'source';
};

/**
 * A target that refers to a named creature from the execution context.
 *
 * The generic parameter `TRef` is constrained by the card definition container
 * (e.g. `CreatureAbility`, `ToolData`, `CreatureAttack`) to only the references
 * that are valid for that execution context, enforcing correctness at compile time.
 *
 * Valid reference values per context:
 *  - `'defender'`       — attack effects (`CreatureAttack.effects`)
 *  - `'attacker'`       — `damaged` / `before-knockout` trigger effects
 *  - `'trigger-target'` — `energy-attachment` trigger effects
 *
 * @example { type: 'contextual', reference: 'defender' }
 * // The creature being attacked (valid in CreatureAttack effects)
 *
 * @example { type: 'contextual', reference: 'attacker' }
 * // The creature that dealt the damage (valid in 'damaged' trigger effects)
 *
 * @example { type: 'contextual', reference: 'trigger-target' }
 * // The creature energy was attached to (valid in 'energy-attachment' trigger effects)
 */
export type ContextualFieldTarget<TRef extends string = string> = {
    type: 'contextual';
    reference: TRef;
};

/**
 * Represents a target that has been resolved to a specific card.
 */
export type ResolvedFieldTarget = {
    type: 'resolved';
    targets: Array<{
        playerId: number;
        fieldIndex: number;
    }>;
};

/**
 * Represents a target that requires a single choice from available options.
 */
export type SingleChoiceFieldTarget = {
    type: 'single-choice';
    chooser: 'self' | 'opponent';
    criteria: FieldTargetCriteria;
};

/**
 * Represents a target that requires multiple choices from available options.
 */
export type MultiChoiceFieldTarget = {
    type: 'multi-choice';
    chooser: 'self' | 'opponent';
    criteria: FieldTargetCriteria;
    /**
     * Number of targets to choose; a fixed number or an EffectValue evaluated once when the target is resolved
     * (the prompt and the validation of its answer use that same number)
     * @example { type: 'coin-flip', headsValue: 1, tailsValue: 0, flipCount: 3 } // Choose one target per heads
     */
    count: number | EffectValue;
    /**
     * When true, the same option may be chosen more than once (a multiset of size
     * `count` rather than `count` distinct options) — e.g. distributing several
     * interchangeable energy units across chosen creatures in any combination,
     * including stacking all of them on one creature.
     */
    allowRepeats?: boolean;
};

/**
 * Represents a target that matches all creature meeting certain criteria.
 */
export type AllMatchingFieldTarget = {
    type: 'all-matching';
    criteria: FieldTargetCriteria;
};

/**
 * Represents a target picked at random from the creatures meeting certain criteria.
 *
 * Picks `count` times at random. Card data must state which kind of pick it is via
 * `allowRepeats`:
 * - `true` (with replacement): "chosen at random N times". The same creature can be picked
 *   multiple times; HP effect handlers aggregate hits per creature so on-damage triggers
 *   fire only once.
 * - `false` (without replacement): "N of ... are chosen at random". Picks are distinct, and
 *   at most one pick per matching creature is made (fewer than `count` if too few match).
 * `count` may be an EffectValue, evaluated when the effect resolves.
 *
 * @example { type: 'random', criteria: { player: 'opponent', location: 'field' }, allowRepeats: true, count: { type: 'count', countType: 'energy', fieldCriteria: { player: 'self', position: 'active' }, energyCriteria: { energyTypes: ['metal'] } } }
 * // One random opposing creature is picked for each metal energy on the own active creature
 */
export type RandomFieldTarget = {
    type: 'random';
    criteria: FieldTargetCriteria;
    /** Number of times to pick; a fixed number or an EffectValue evaluated when the effect resolves */
    count: number | EffectValue;
    /** Whether the same creature may be picked more than once (same meaning as on `MultiChoiceFieldTarget`). */
    allowRepeats: boolean;
};

/**
 * Union type for single targets (fixed, resolved, or choice-based).
 * Uses the default `ContextualFieldTarget<string>` — permissive for framework use.
 * Prefer the generic `FieldTarget<TContextualRefs>` when authoring card definitions.
 */
export type SingleFieldTarget = FixedFieldTarget | SingleChoiceFieldTarget | ResolvedFieldTarget | ContextualFieldTarget<string>;

/**
 * Union type for multi-targets (choice-based, all-matching or random).
 */
export type MultiFieldTarget = MultiChoiceFieldTarget | AllMatchingFieldTarget | RandomFieldTarget;

/**
 * Union type representing all possible field target specifications.
 *
 * The generic parameter `TContextualRefs` constrains which contextual `reference`
 * values are allowed.  When `TContextualRefs = never` no contextual targets are
 * permitted.  When it is omitted the default `string` is used (permissive — the
 * appropriate default for framework/handler code that resolves targets at runtime).
 *
 * Card-definition containers (`CreatureAbility`, `ToolData`, `CreatureAttack`)
 * derive the correct `TContextualRefs` from their execution context via
 * `TriggerContextualRefs`, providing compile-time enforcement.
 */
export type FieldTarget<TContextualRefs extends string = string> =
    | FixedFieldTarget
    | SingleChoiceFieldTarget
    | ResolvedFieldTarget
    | MultiChoiceFieldTarget
    | AllMatchingFieldTarget
    | RandomFieldTarget
    | ([TContextualRefs] extends [never] ? never : ContextualFieldTarget<TContextualRefs>);
