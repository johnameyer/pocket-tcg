import { CardCriteria } from '../criteria/card-criteria.js';
import { EffectValue } from '../effect-value-types.js';

/**
 * `CardTarget` is the single target family used for all card selection - both the
 * generic `ResolutionRequirement` pipeline (see `CardTargetResolver` / `effect-applier.ts`,
 * used e.g. by evolution-skip and move-cards) and SearchEffect's own bespoke ad-hoc resolution (which
 * resolves candidates directly via `CardTargetResolver.getAvailableCards()` in its
 * `apply()` rather than going through a `ResolutionRequirement`).
 */
export type CardLocation = 'hand' | 'deck' | 'discard';

/**
 * The cards at the top of a deck. The window is taken first and then filtered by criteria,
 * so "the top 3 cards" means those 3 cards whether or not they match.
 */
export type DeckWindow = {
    from: 'top';
    n: number | EffectValue;
};

/**
 * Where a card target looks. Only a deck has an order, so only a deck can be narrowed to a window.
 */
export type CardZone =
    | { location: Exclude<CardLocation, 'deck'> }
    | { location: 'deck'; window?: DeckWindow };

/**
 * A card target that doesn't require player selection - either every card at the
 * location (no criteria) or, when `criteria` is given, whichever cards match it.
 */
export type FixedCardTarget = {
    type: 'fixed';
    player: 'self' | 'opponent';
    criteria?: CardCriteria;
} & CardZone;

/**
 * A card target requiring a single choice among cards matching `criteria`.
 */
export type SingleChoiceCardTarget<TRef extends string = string> = {
    type: 'single-choice';
    chooser: 'self' | 'opponent';
    /** Whose cards are chosen from, which can differ from the chooser */
    player: 'self' | 'opponent';
    criteria?: CardCriteria;
} & CardZone;

/**
 * A card target requiring a choice of multiple (up to `count`) cards matching `criteria`.
 * `count` may be an EffectValue, evaluated when the effect resolves.
 */
export type MultiChoiceCardTarget<TRef extends string = string> = {
    type: 'multi-choice';
    chooser: 'self' | 'opponent';
    /** Whose cards are chosen from, which can differ from the chooser */
    player: 'self' | 'opponent';
    criteria?: CardCriteria;
    count: number | EffectValue;
} & CardZone;

/**
 * Up to `count` cards picked at random from the cards matching `criteria`.
 * With `player: 'both'` the pick is made from both players' cards pooled together.
 */
export type RandomCardTarget = {
    type: 'random';
    player: 'self' | 'opponent' | 'both';
    criteria?: CardCriteria;
    count: number | EffectValue;
} & CardZone;

/**
 * Represents a card target that has been resolved to specific card instances, with where each one is.
 */
export type ResolvedCardTarget = {
    type: 'resolved';
    location: CardLocation;
    cards: Array<{ instanceId: string; playerId: number }>;
};

/**
 * Union type representing all possible card target specifications.
 *
 * `TRef` is kept for API consistency with `FieldTarget<TContextualRefs>` but is
 * currently unused within `CardTarget` itself - none of these target shapes carry a
 * contextual reference the way `ContextualFieldTarget` does.
 */
export type CardTarget<TRef extends string = string> =
    | FixedCardTarget
    | SingleChoiceCardTarget<TRef>
    | MultiChoiceCardTarget<TRef>
    | RandomCardTarget
    | ResolvedCardTarget;
