import { FieldCriteria, FieldTargetCriteria } from './criteria/field-target-criteria.js';
import { BaseCardCriteria, CardCriteria } from './criteria/card-criteria.js';
import { EnergyCriteria } from './targets/energy-target.js';
import { CardZone } from './targets/card-target.js';

/**
 * Represents a constant numeric value.
 */
export type ConstantValue = {
    type: 'constant';
    value: number;
};

/**
 * How many cards the latest earlier move-cards effect of the same card (or ability, attack, ...) moved, for effects
 * that happen once per card moved; 0 when none has.
 * @example { type: 'moved-count' }
 */
export type MovedCountValue = {
    type: 'moved-count';
};

/**
 * Represents a value resolved from player context (like hand size, points).
 */
export type PlayerContextResolvedValue = {
    type: 'player-context-resolved';
    source: 'hand-size' | 'points-to-win' | 'current-points';
    playerContext: 'self' | 'opponent';
};

/**
 * Represents a value that is calculated by multiplying a base value by a multiplier.
 */
export type MultiplicationValue = {
    type: 'multiplication';
    base: EffectValue;
    multiplier: EffectValue;
};

/**
 * Represents a value that depends on coin flip results.
 * flipCount may be a fixed number or a dynamic EffectValue evaluated at resolution time.
 */
export type CoinFlipValue = {
    type: 'coin-flip';
    headsValue: number;
    tailsValue: number;
    flipCount?: number | EffectValue;
};

/**
 * Represents a value from flipping a coin until it lands tails: headsValue for each heads.
 * The final tails contributes nothing.
 *
 * @example { type: 'flip-until-tails', headsValue: 40 } // 40 damage for each heads
 */
export type FlipUntilTailsValue = {
    type: 'flip-until-tails';
    headsValue: number;
};

/**
 * Represents a value that is calculated by adding multiple values together.
 */
export type AdditionValue = {
    type: 'addition';
    values: EffectValue[];
};

/**
 * Represents a value that depends on a condition being met.
 */
export type ConditionalValue = {
    type: 'conditional';
    condition: FieldCriteria;
    trueValue: EffectValue;
    falseValue: EffectValue;
};

/**
 * The set of comparison operators used in ComparisonValue.
 */
export type ComparisonOperator = '>' | '<' | '>=' | '<=' | '==';

/**
 * Represents a value that depends on comparing two resolved values using an operator.
 * @example { type: 'comparison', left: { type: 'count', countType: 'energy', fieldCriteria: { player: 'self', position: 'active' } }, operator: '>', right: { type: 'constant', value: 5 }, trueValue: { type: 'constant', value: 30 }, falseValue: { type: 'constant', value: 0 } }
 * @example { type: 'comparison', left: { type: 'count', countType: 'field', criteria: { player: 'self' } }, operator: '<', right: { type: 'count', countType: 'field', criteria: { player: 'opponent' } }, trueValue: { type: 'constant', value: 30 }, falseValue: { type: 'constant', value: 0 } }
 */
export type ComparisonValue = {
    type: 'comparison';
    left: EffectValue;
    operator: ComparisonOperator;
    right: EffectValue;
    trueValue: EffectValue;
    falseValue: EffectValue;
};

/**
 * Represents counting field cards matching criteria.
 * @example { type: 'count', countType: 'field', criteria: { position: 'bench' } } // Count benched creatures
 * @example { type: 'count', countType: 'field', criteria: { player: 'self', position: 'bench' } } // Count own benched
 */
export type FieldCountValue = {
    type: 'count';
    countType: 'field';
    criteria: FieldTargetCriteria;
};

/**
 * Represents counting energy matching criteria.
 * @example { type: 'count', countType: 'energy', fieldCriteria: { player: 'self', position: 'active' }, energyCriteria: { energyTypes: ['fire'] } } // Count fire energy on active
 * @example { type: 'count', countType: 'energy', fieldCriteria: { player: 'self' } } // Count all energy on own creatures
 */
export type EnergyCountValue = {
    type: 'count';
    countType: 'energy';
    fieldCriteria: FieldTargetCriteria;
    energyCriteria?: EnergyCriteria;
};

/**
 * Represents counting cards matching criteria in hand, deck, or discard.
 * @example { type: 'count', countType: 'card', player: 'opponent', location: 'hand' } // Count opponent's hand
 * @example { type: 'count', countType: 'card', player: 'self', location: 'discard', criteria: { cardType: 'supporter' } } // Count supporters in discard
 * @example { type: 'count', countType: 'card', player: 'self', location: 'deck', window: { from: 'top', n: 3 }, criteria: { cardType: 'item' } } // Count items among the top 3 cards of the deck
 */
export type CardCountValue = {
    type: 'count';
    countType: 'card';
    player: 'self' | 'opponent';
    criteria?: CardCriteria;
} & CardZone;

/**
 * Represents counting damage on a specific creature.
 * @example { type: 'count', countType: 'damage', fieldCriteria: { player: 'self', position: 'active' } } // Count damage on own active
 */
export type DamageCountValue = {
    type: 'count';
    countType: 'damage';
    fieldCriteria: FieldTargetCriteria;
};

/**
 * Criteria for matching the Stadium in play.
 * @property player - Who played the Stadium, relative to the source player; absent means either player
 * @property names - The Stadium's name must match this filter
 * @property excludeNames - The Stadium's name must not match this filter
 */
export type StadiumCriteria = {
    player?: 'self' | 'opponent';
} & Pick<BaseCardCriteria, 'names' | 'excludeNames'>;

/**
 * A presence check for the Stadium in play: 1 if a Stadium matching the criteria is in play, otherwise 0.
 * Usable anywhere a number or condition is accepted, e.g. as the `multiplier` of a `multiplication` for
 * "+N damage if a Stadium is in play", or as a conditional-delegation condition (non-zero means true).
 * @example { type: 'stadium-in-play' } // Whether any Stadium is in play
 * @example { type: 'stadium-in-play', criteria: { player: 'opponent' } } // Whether your opponent's Stadium is in play
 * @example { type: 'stadium-in-play', criteria: { names: { contains: 'Gym' } } } // Whether a Gym Stadium is in play
 */
export type StadiumInPlayValue = {
    type: 'stadium-in-play';
    criteria?: StadiumCriteria;
};

/**
 * Union type for all count value types.
 */
export type CountValue = FieldCountValue | EnergyCountValue | CardCountValue | DamageCountValue;

/**
 * Union type representing all possible effect values.
 * Used to define dynamic values in effects that can be resolved at runtime.
 */
export type EffectValue = ConstantValue | PlayerContextResolvedValue | MovedCountValue | MultiplicationValue | CoinFlipValue | FlipUntilTailsValue | AdditionValue | ConditionalValue | ComparisonValue | CountValue | StadiumInPlayValue;
