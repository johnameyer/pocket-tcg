import { FieldTarget, FieldTargetCriteria } from './targets/field-target.js';
import { EffectValue } from './effect-value-types.js';
import { EnergyRequirementType } from './energy-types.js';
import { CardTarget, ResolvedCardTarget } from './targets/card-target.js';
import { ChoiceTarget } from './targets/choice-target.js';
import { PlayerTarget } from './targets/player-target.js';
import { Duration } from './duration-types.js';
import { EnergyTarget } from './targets/energy-target.js';
import { CardCriteria, CreatureCardTypeCriteria } from './criteria/card-criteria.js';
import { Trigger } from './card-types.js';

export type TriggerType = Trigger['type'];

/**
 * Represents status conditions that can be applied to creatures.
 */
export type StatusCondition = 'sleep' | 'burn' | 'confusion' | 'paralysis' | 'poison';

/**
 * Represents an effect that modifies a creature's HP (healing or damage).
 * @property {string} type - Always 'hp' to identify this effect type
 * @property {EffectValue} amount - The amount of HP to heal or damage
 * @property {FieldTarget} target - The target(s) of the effect
 * @property {string} operation - Whether to 'heal' or 'damage' the target
 * @example { type: 'hp', amount: { type: 'constant', value: 30 }, target: { type: 'fixed', player: 'self', position: 'active' }, operation: 'heal' }
 * // Heal 30 HP from your active creature
 */
export type HpEffect<TContextualRefs extends string = string> = {
    type: 'hp';
    amount: EffectValue;
    target: FieldTarget<TContextualRefs>;
    operation: 'heal' | 'damage';
};

/**
 * Represents an effect that applies a status condition to a target.
 * @property {string} type - Always 'status' to identify this effect type
 * @property {StatusCondition} condition - The status condition to apply
 * @property {FieldTarget} target - The target(s) to apply the status to
 * @example { type: 'status', condition: 'poison', target: { type: 'fixed', player: 'opponent', position: 'active' } }
 * // Apply poison to opponent's active creature
 */
export type StatusEffect<TContextualRefs extends string = string> = {
    type: 'status';
    condition: StatusCondition;
    target: FieldTarget<TContextualRefs>;
};

/**
 * Represents an effect that draws cards from the deck.
 * @property {string} type - Always 'draw' to identify this effect type
 * @property {EffectValue} amount - The number of cards to draw
 * @example { type: 'draw', amount: { type: 'constant', value: 3 } }
 * // Draw 3 cards
 */
export type DrawEffect = {
    type: 'draw';
    amount: EffectValue;
};

/**
 * Represents an effect that attaches energy to creatures.
 * @property {string} type - Always 'energy-attach' to identify this effect type
 * @property {EnergyRequirementType} energyType - The kind of energy to attach (colorless is allowed, e.g. 'Take a Colorless Energy from your Energy Zone')
 * @property {EffectValue} amount - The amount of energy to attach
 * @property {FieldTarget} target - The target creature(s) to attach energy to
 * @example { type: 'energy-attach', energyType: 'fire', amount: { type: 'constant', value: 1 }, target: { type: 'fixed', player: 'self', position: 'active' } }
 * // Attach 1 fire energy to your active creature
 */
export type EnergyAttachEffect<TContextualRefs extends string = string> = {
    type: 'energy-attach';
    energyType: EnergyRequirementType;
    amount: EffectValue;
    target: FieldTarget<TContextualRefs>;
};

/**
 * Represents an effect that discards energy from creatures.
 * @property {string} type - Always 'energy-discard' to identify this effect type
 * @property {EnergyTarget} energySource - The energy to discard (includes field target, energy criteria, and count)
 * @example { type: 'energy-discard', energySource: { type: 'field', fieldTarget: { type: 'fixed', player: 'self', position: 'active' }, criteria: { energyTypes: ['psychic', 'darkness'] }, count: 2 } }
 * // Discard a psychic and a dark energy from your active creature
 */
export type EnergyDiscardEffect<TContextualRefs extends string = string> = {
    type: 'energy-discard';
    energySource: EnergyTarget<TContextualRefs>;
};

/**
 * Where moved cards arrive. A deck takes them on top, at the bottom, or shuffled in.
 */
export type CardArrival =
    | { location: 'hand' }
    | { location: 'discard' }
    | { location: 'deck'; placement: 'top' | 'bottom' | 'shuffle' };

/**
 * Where moved cards go. `player` is whose zone they land in, relative to the effect's owner;
 * when omitted, each card goes back to the zone of the player it was taken from.
 */
export type CardDestination = CardArrival & { player?: 'self' | 'opponent' };

/**
 * Cards that don't come from any zone, as they aren't from a deck list: one new card of each template
 * is made for the effect's owner (or for `destination.player`), and recorded as created so that it can be
 * told apart from the cards the game started with. A card that can't arrive, such as for a full hand,
 * is not made at all.
 * @example { type: 'create', templateIds: [ 'sweet-honey' ] }
 */
export type CreateCardsSource = {
    type: 'create';
    templateIds: string[];
};

/**
 * Represents an effect that moves cards from one zone to another, or brings new cards into one.
 * @property {CardTarget | CreateCardsSource} source - The cards to move (fixed, chosen or random; a deck can be narrowed to its top cards), or the cards to create
 * @property {CardDestination} destination - Where they go
 * @example { type: 'move-cards', source: { type: 'fixed', player: 'opponent', location: 'deck', window: { from: 'top', n: 1 } }, destination: { location: 'discard' } }
 * // Discard the top card of the opponent's deck
 * @example { type: 'move-cards', source: { type: 'random', player: 'opponent', location: 'discard', criteria: { cardType: 'item' }, count: 1 }, destination: { location: 'hand', player: 'self' } }
 * // Put a random Item from the opponent's discard pile into your hand
 * @example { type: 'move-cards', source: { type: 'create', templateIds: [ 'sweet-honey' ] }, destination: { location: 'hand' } }
 * // Put a Sweet Honey that is not from your deck into your hand
 */
export type MoveCardsEffect = {
    type: 'move-cards';
    source: CardTarget | CreateCardsSource;
    destination: CardDestination;
};

/**
 * Represents an effect that moves damage counters from one creature to another.
 * @example { type: 'move-damage', amount: { type: 'constant', value: 30 }, from: { type: 'fixed', player: 'self', position: 'active' }, to: { type: 'fixed', player: 'self', position: 'source' } }
 * @example { type: 'move-damage', amount: 'all', from: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', fieldCriteria: { hasDamage: true } } }, to: { type: 'fixed', player: 'self', position: 'source' } }
 */
export type MoveDamageEffect<TContextualRefs extends string = string> = {
    type: 'move-damage';
    /** Amount of damage to move, or 'all' to move all damage from the source */
    amount: EffectValue | 'all';
    from: FieldTarget<TContextualRefs>;
    to: FieldTarget<TContextualRefs>;
};

/**
 * Represents an effect that shuffles deck or hand.
 * @property {string} type - Always 'shuffle' to identify this effect type
 * @property {PlayerTarget} target - The player whose deck/hand to shuffle
 * @property {boolean} [shuffleHand] - If true, shuffles hand; otherwise shuffles deck
 * @property {EffectValue} [drawAfter] - Optional number of cards to draw after shuffling
 * @example { type: 'shuffle', target: 'self', shuffleHand: true, drawAfter: { type: 'constant', value: 3 } }
 * // Shuffle opponent's hand and draw 3 cards
 */
export type ShuffleEffect = {
    type: 'shuffle';
    target: PlayerTarget;
    shuffleHand?: boolean;
    drawAfter?: EffectValue;
};

/**
 * Represents an effect that switches active and benched creatures.
 * @property {string} type - Always 'switch' to identify this effect type
 * @property {FieldTarget} target - The creature to switch out (typically the active creature)
 * @property {FieldTarget} switchWith - The creature to switch in (typically a benched creature to become active)
 * @example { type: 'switch', target: { type: 'fixed', player: 'self', position: 'active' }, switchWith: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', position: 'bench' }} }
 * // Switch your active creature with a benched one
 */
export type SwitchEffect<TContextualRefs extends string = string> = {
    type: 'switch';
    target: FieldTarget<TContextualRefs>;
    switchWith: FieldTarget<TContextualRefs>;
};

/**
 * Represents an effect that transfers energy between cards.
 * @property {string} type - Always 'energy-transfer' to identify this effect type
 * @property {EnergyTarget} source - The source of the energy to transfer (specifies which energy and from where)
 * @property {FieldTarget} target - The destination creature to receive energy (where energy goes to)
 * @example { type: 'energy-transfer', source: { type: 'field', fieldTarget: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field' }}, criteria: { energyTypes: ['fire', 'grass'] }, count: 1 }, target: { type: 'fixed', player: 'self', position: 'active' } }
 * // Transfer 1 fire or grass energy from a field creature to active creature
 */
export type EnergyTransferEffect<TContextualRefs extends string = string> = {
    type: 'energy-transfer';
    source: EnergyTarget<TContextualRefs>;
    target: FieldTarget<TContextualRefs>;
};

/**
 * Represents an effect that prevents damage to a target.
 * @property {string} type - Always 'prevent-damage' to identify this effect type
 * @property {FieldTarget} target - The creature to protect from damage (where damage is being prevented)
 * @property {FieldTargetCriteria} damageSource - Criteria matching which attackers' damage to block
 * @property {Duration} duration - How long the damage is prevented
 * @example { type: 'prevent-damage', target: { type: 'fixed', player: 'self', position: 'active' }, damageSource: { player: 'opponent', fieldCriteria: { cardCriteria: { attributes: { ex: true } } } }, duration: 'until-end-of-next-turn' }
 * // Your active creature prevents all damage from opponent's ex creatures
 */
export type PreventDamageEffect = {
    type: 'prevent-damage';
    target: FieldTargetCriteria;
    damageSource: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that reduces incoming damage to a target.
 * @property {string} type - Always 'damage-reduction' to identify this effect type
 * @property {EffectValue} amount - The amount of damage to reduce from incoming damage
 * @property {FieldTargetCriteria} damageSource - Criteria for matching which attacker's damage to reduce (evaluated passively against source creature)
 * @property {FieldTargetCriteria} target - Criteria for which creatures to protect (evaluated passively)
 * @property {Duration} duration - How long the protection persists
 * @example { type: 'damage-reduction', amount: { type: 'constant', value: 20 }, damageSource: { fieldCriteria: { attributes: { ex: true } } }, target: { player: 'self', position: 'active' }, duration: 'this-turn' }
 * // Reduce all incoming damage to your active creature from ex creatures by 20 this turn
 */
export type DamageReductionEffect = {
    type: 'damage-reduction';
    amount: EffectValue;
    damageSource: FieldTargetCriteria;
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that prevents retreat from a creature.
 * @property {string} type - Always 'retreat-prevention' to identify this effect type
 * @property {FieldTargetCriteria} target - Criteria for which creatures cannot retreat (evaluated passively)
 * @property {string} duration - How long the creature cannot retreat
 * @example { type: 'retreat-prevention', target: { player: 'opponent', position: 'active' }, duration: 'until-end-of-turn' }
 * // Opponent's active creature cannot retreat until end of turn
 */
export type RetreatPreventionEffect = {
    type: 'retreat-prevention';
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that lets a Basic creature evolve directly to Stage 2, skipping
 * Stage 1, consuming a Stage 2 card from hand (a "Rare Candy"-style effect). Always
 * self-only Basic -> Stage 2; there are no variants or restrictions to configure.
 * @property {string} type - Always 'evolution-skip' to identify this effect type
 * @property {FieldTarget} fieldBase - The Basic creature on the field to evolve
 * @property {CardTarget} handEvolution - The Stage 2 card in hand consumed by the evolution
 * @example { type: 'evolution-skip', fieldBase: { type: 'fixed', player: 'self', position: 'active' }, handEvolution: { type: 'fixed', location: 'hand' } }
 * // Your active basic creature evolves directly to a matching Stage 2 card from hand
 */
export type EvolutionSkipEffect<TContextualRefs extends string = string> = {
    type: 'evolution-skip';
    fieldBase: FieldTarget<TContextualRefs>;
    handEvolution: CardTarget<TContextualRefs>;
};

/**
 * Represents an effect that allows flexible evolution paths.
 * @property {string} type - Always 'evolution-flexibility' to identify this effect type
 * @property {string} target - The card which has flexibility
 * @example { type: 'evolution-flexibility', target: 'evolution-creature', baseForm: 'basic-creature' }
 * // Evolution Creature can evolve from Basic Creature
 */
export type EvolutionFlexibilityEffect = {
    type: 'evolution-flexibility';
    target: string;
    baseForm: string;
    duration: Duration;
};

/**
 * Represents an effect that ends the current turn immediately.
 * @property {string} type - Always 'end-turn' to identify this effect type
 * @example { type: 'end-turn' }
 * // End your turn immediately
 */
export type EndTurnEffect = {
    type: 'end-turn';
};

/**
 * Represents an effect that manipulates coin flip outcomes.
 * @property {string} type - Always 'coin-flip-manipulation' to identify this effect type
 * @property {boolean} guaranteeNextHeads - If true, guarantees the next coin flip is heads
 * @example { type: 'coin-flip-manipulation', guaranteeNextHeads: true }
 * // Your next coin flip is guaranteed to be heads
 */
export type CoinFlipManipulationEffect = {
    type: 'coin-flip-manipulation';
    guaranteeNextHeads: boolean;
    duration: Duration;
};

/**
 * Represents an effect that increases damage output from attacks.
 * @property {string} type - Always 'damage-boost' to identify this effect type
 * @property {EffectValue} amount - The amount of additional damage to deal in attacks
 * @property {FieldTargetCriteria} damageSource - Criteria for matching which creature's attacks are boosted (evaluated passively against source creature)
 * @property {FieldTargetCriteria} target - Which opponent creatures receive the boosted damage (evaluated passively)
 * @property {Duration} duration - How long the boost persists
 * @example { type: 'damage-boost', amount: { type: 'constant', value: 30 }, damageSource: { fieldCriteria: { attributes: { ex: true } } }, target: { player: 'opponent', position: 'active' }, duration: 'this-turn' }
 * // Ex creatures deal 30 more damage to opponent's active creature this turn
 */
export type DamageBoostEffect = {
    type: 'damage-boost';
    amount: EffectValue;
    damageSource: FieldTargetCriteria;
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that increases a creature's maximum HP.
 * @property {string} type - Always 'hp-bonus' to identify this effect type
 * @property {EffectValue} amount - The amount of HP to add to maximum HP
 * @property {FieldTargetCriteria} target - Criteria for which creatures to boost max HP for (evaluated passively)
 * @property {Duration} duration - How long the bonus persists
 * @example { type: 'hp-bonus', amount: { type: 'constant', value: 50 }, target: { player: 'self', position: 'active' }, duration: 'this-turn' }
 * // Your active creature gains 50 maximum HP this turn
 */
export type HpBonusEffect = {
    type: 'hp-bonus';
    amount: EffectValue;
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that shuts off the abilities of the creatures it targets.
 *
 * "Ability" means the creature's own `ability` — manual, triggered and passive. A suppressed creature's
 * ability can't be used, its triggers don't fire and the passive effects it registered stop applying.
 * Attacks, Tools and Stadiums are not abilities and keep working. Effects that an ability already
 * resolved with their own duration (e.g. "this turn" from a manual ability) are not undone.
 *
 * Suppression is evaluated whenever it is queried, so it starts and stops applying as the suppressor
 * (or the target) enters, leaves or moves on the field. Suppression itself is never suppressed: whether
 * an ability-suppression effect is in effect does not depend on any other creature's ability being
 * active, so two creatures that suppress each other both stay suppressed.
 *
 * Unlike the other modifiers it can't take a `condition`: it is consulted wherever abilities are
 * checked, which can't evaluate effect values.
 * @property {string} type - Always 'ability-suppression' to identify this effect type
 * @property {FieldTargetCriteria} target - Criteria for which creatures have no abilities (evaluated passively)
 * @property {Duration} duration - How long the abilities are shut off
 * @example { type: 'ability-suppression', target: { player: 'opponent' }, duration: { type: 'while-in-play' } }
 * // While this creature is in play, the opponent's creatures have no abilities
 */
export type AbilitySuppressionEffect = {
    type: 'ability-suppression';
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that modifies the energy cost of retreating.
 *
 * Precedence: every applicable 'increase' and 'decrease' is added to the creature's printed retreat
 * cost, and the total is floored at 0. If any 'set' applies, it then replaces that total — so a
 * creature with "no Retreat Cost" (set to 0) still retreats for free under an opponent's +1. If
 * several 'set' modifiers apply, the lowest amount wins.
 *
 * @property {string} type - Always 'retreat-cost-modification' to identify this effect type
 * @property {'increase' | 'decrease' | 'set'} operation - Whether to increase or decrease the retreat cost, or set it to exactly `amount`
 * @property {EffectValue} amount - The amount to modify retreat cost by (must be positive), or the cost to set
 * @property {FieldTargetCriteria} target - Criteria for which creatures to modify retreat cost for (evaluated passively)
 * @property {Duration} duration - How long the modification persists
 * @example { type: 'retreat-cost-modification', operation: 'decrease', amount: { type: 'constant', value: 1 }, target: { player: 'self', position: 'active' }, duration: 'this-turn' }
 * // Your active creature can retreat for 1 less energy this turn
 * @example { type: 'retreat-cost-modification', operation: 'set', amount: { type: 'constant', value: 0 }, target: { isSource: true }, duration: { type: 'while-in-play' } }
 * // This creature has no retreat cost
 */
export type RetreatCostModificationEffect = {
    type: 'retreat-cost-modification';
    operation: 'increase' | 'decrease' | 'set';
    amount: EffectValue;
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that evaluates any EffectValue as a condition (non-zero = true) and applies
 * one set of effects when the condition is met, and another set when it is not.
 * This enables branching on coin flips, energy counts, comparisons, or any other EffectValue.
 * @property {string} type - Always 'conditional-delegation' to identify this effect type
 * @property {EffectValue} condition - A value evaluated at runtime; non-zero means "condition met"
 * @property {Effect[]} trueEffects - Effects to apply when the condition evaluates to non-zero
 * @property {Effect[]} falseEffects - Effects to apply when the condition evaluates to zero (may be empty)
 * @example { type: 'conditional-delegation', condition: { type: 'coin-flip', headsValue: 1, tailsValue: 0 }, trueEffects: [{ type: 'hp', ... }], falseEffects: [] }
 * // Flip 1 coin: apply damage on heads, do nothing on tails
 * @example { type: 'conditional-delegation', condition: { type: 'comparison', left: { type: 'coin-flip', headsValue: 1, tailsValue: 0, flipCount: 3 }, operator: '>=', right: { type: 'constant', value: 2 }, trueValue: { type: 'constant', value: 1 }, falseValue: { type: 'constant', value: 0 } }, trueEffects: [{ type: 'hp', ... }], falseEffects: [{ type: 'status', ... }] }
 * // Flip 3 coins: apply damage if 2+ are heads, otherwise apply status
 */
export type ConditionalDelegationEffect<TContextualRefs extends string = string> = {
    type: 'conditional-delegation';
    condition: EffectValue;
    trueEffects: Effect<TContextualRefs>[];
    falseEffects: Effect<TContextualRefs>[];
};

/**
 * Represents an effect that lets the player choose from multiple named options, each with different effects.
 * The player selects one option and its effects are applied.
 * @property {string} type - Always 'choice-delegation' to identify this effect type
 * @property {ChoiceTarget} choice - The declarative choice target (names must match `options[].name`); resolved via the generic ResolutionRequirement pipeline
 * @property {Array<{name: string, effects: Effect[]}>} options - The available choices' effects, looked up by the resolved choice's value
 * @example { type: 'choice-delegation', choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Draw 3', value: 'Draw 3' }, { name: 'Heal 30', value: 'Heal 30' }] }, options: [{ name: 'Draw 3', effects: [{ type: 'draw', amount: { type: 'constant', value: 3 } }] }, { name: 'Heal 30', effects: [{ type: 'hp', ... }] }] }
 * // Player chooses to either draw 3 cards or heal 30 HP
 */
export type ChoiceDelegationEffect<TContextualRefs extends string = string> = {
    type: 'choice-delegation';
    choice: ChoiceTarget;
    options: Array<{
        name: string;
        effects: Effect<TContextualRefs>[];
    }>;
};

/**
 * Represents an effect that schedules other effects for a future turn phase.
 * @property {string} type - Always 'delayed' to identify this effect type
 * @property {number} delayTurns - How many turns to wait before the effect can trigger
 * @property {'self' | 'opponent'} targetPlayer - Which player relative to the source player should receive the delayed trigger
 * @property {'start-of-turn' | 'end-of-turn'} phase - Which phase should fire the delayed effect
 * @property {Effect[]} effects - The effects to apply once the trigger is reached
 */
export type DelayedEffect<TContextualRefs extends string = string> = {
    type: 'delayed';
    delayTurns: number;
    targetPlayer: 'self' | 'opponent';
    phase: 'start-of-turn' | 'end-of-turn';
    effects: Effect<TContextualRefs>[];
};

/**
 * Attempts the first effect; if it can be applied, also applies the second.
 * If the attempt cannot be applied (canApply returns false or required targets are
 * unavailable), neither effect fires. Models card text like "Discard X. If you do, …"
 * @property {string} type - Always 'try-then' to identify this effect type
 * @property {Effect} attempt - The effect to attempt; gates whether `then` runs
 * @property {Effect} then - The effect to apply only if `attempt` succeeds
 * @example { type: 'try-then', attempt: { type: 'move-cards', ... }, then: { type: 'hp', ... } }
 * // Discard a card from your hand. If you do, deal damage.
 */
export type TryThenEffect<TContextualRefs extends string = string> = {
    type: 'try-then';
    attempt: Effect<TContextualRefs>;
    then: Effect<TContextualRefs>;
};

/**
 * Represents an effect that puts creatures from a hand, deck or discard pile onto the bench of the
 * player whose cards they are, while that bench has room.
 * @property {string} type - Always 'pull-to-bench' to identify this effect type
 * @property {CreatureCardTarget} source - The creatures to place (fixed, chosen or random)
 * @example { type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', stage: 0 }, count: 1 } }
 * // Put 1 random basic creature from your deck onto your bench
 * @example { type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', stage: 0 }, count: { type: 'coin-flip', headsValue: 1, tailsValue: 0, flipCount: 2 } } }
 * // Flip 2 coins; put a random basic creature onto your bench for each heads
 * @example { type: 'pull-to-bench', source: { type: 'single-choice', chooser: 'self', player: 'opponent', location: 'discard', criteria: { cardType: 'creature', stage: 0 } } }
 * // Put a basic creature from your opponent's discard pile onto their bench
 */
export type PullToBenchEffect = {
    type: 'pull-to-bench';
    source: CreatureCardTarget;
};

/**
 * A card target that can only ever match creatures, by requiring creature criteria.
 */
export type CreatureCardTarget = (Exclude<CardTarget, ResolvedCardTarget> & { criteria: CreatureCardTypeCriteria }) | ResolvedCardTarget;

/**
 * Immediate effects that are resolved immediately and don't persist over time.
 * These effects typically modify game state directly (e.g., draw cards, deal damage).
 *
 * The generic `TRefs` parameter propagates to all member types that accept a
 * `FieldTarget`, constraining which contextual `reference` values are valid.
 * Defaults to `string` (permissive) for framework/handler code.
 */
export type ImmediateEffect<TContextualRefs extends string = string> =
    | HpEffect<TContextualRefs>
    | StatusEffect<TContextualRefs>
    | DrawEffect
    | EnergyAttachEffect<TContextualRefs>
    | EnergyDiscardEffect<TContextualRefs>
    | MoveCardsEffect
    | MoveDamageEffect<TContextualRefs>
    | ShuffleEffect
    | SwitchEffect<TContextualRefs>
    | EnergyTransferEffect<TContextualRefs>
    | CoinFlipManipulationEffect
    | EvolutionSkipEffect<TContextualRefs>
    | EndTurnEffect
    | ToolDiscardEffect<TContextualRefs>
    | StadiumDiscardEffect
    | StatusRecoveryEffect<TContextualRefs>
    | SwapCardsEffect
    | RemoveFieldCardEffect<TContextualRefs>
    | PullEvolutionEffect<TContextualRefs>
    | ConditionalDelegationEffect<TContextualRefs>
    | ChoiceDelegationEffect<TContextualRefs>
    | TryThenEffect<TContextualRefs>
    | PullToBenchEffect;

/**
 * Represents an effect that prevents playing specific card types.
 * @property {string} type - Always 'prevent-playing' to identify this effect type
 * @property {Array<'creature' | 'item' | 'supporter' | 'tool'>} cardTypes - Which card types cannot be played
 * @property {'self' | 'opponent' | 'both'} target - Which player(s) cannot play the cards
 * @property {Duration} duration - How long the prevention persists
 * @example { type: 'prevent-playing', cardTypes: ['item'], target: 'opponent', duration: 'this-turn' }
 * // Opponent cannot play items this turn
 */
export type PreventPlayingEffect = {
    type: 'prevent-playing';
    cardTypes: Array<'creature' | 'item' | 'supporter' | 'tool'>;
    target: 'self' | 'opponent' | 'both';
    duration: Duration;
};

/**
 * Represents an effect that prevents a creature from attacking.
 * @property {string} type - Always 'prevent-attack' to identify this effect type
 * @property {FieldTargetCriteria} target - Criteria for which creatures cannot attack (evaluated passively)
 * @property {Duration} duration - How long creatures cannot attack
 * @example { type: 'prevent-attack', target: { player: 'opponent', position: 'active' }, duration: 'until-end-of-next-turn' }
 * // Opponent's active creature cannot attack until end of next turn
 */
export type PreventAttackEffect = {
    type: 'prevent-attack';
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that prevents energy attachment to creatures.
 * @property {string} type - Always 'prevent-energy-attachment' to identify this effect type
 * @property {FieldTargetCriteria} target - Criteria for which creatures cannot receive energy (evaluated passively)
 * @property {Duration} duration - How long energy attachment is prevented
 * @example { type: 'prevent-energy-attachment', target: { player: 'opponent', position: 'active' }, duration: 'this-turn' }
 * // Opponent cannot attach energy to their active creature this turn
 */
export type PreventEnergyAttachmentEffect = {
    type: 'prevent-energy-attachment';
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that modifies the attack energy cost of one energy type.
 * @property {string} type - Always 'attack-energy-cost-modifier' to identify this effect type
 * @property {EnergyRequirementType} energyType - The energy type whose requirement changes; other requirements are untouched
 * @property {EffectValue} amount - The amount to modify that requirement by (positive to increase, negative to decrease)
 * @property {FieldTargetCriteria} target - Criteria for which creatures have modified attack costs (evaluated passively)
 * @property {Duration} duration - How long the modifier persists
 * @example { type: 'attack-energy-cost-modifier', energyType: 'colorless', amount: { type: 'constant', value: -1 }, target: { player: 'self', position: 'active' }, duration: 'this-turn' }
 * // Your active creature's attacks cost 1 less Colorless Energy this turn
 */
export type AttackEnergyCostModifierEffect = {
    type: 'attack-energy-cost-modifier';
    energyType: EnergyRequirementType;
    amount: EffectValue;
    target: FieldTargetCriteria;
    duration: Duration;
};

/**
 * Represents an effect that discards tools from target creatures.
 * @property {string} type - Always 'tool-discard' to identify this effect type
 * @property {FieldTarget} target - The creature(s) to discard tools from
 * @example { type: 'tool-discard', target: { type: 'fixed', player: 'opponent', position: 'active' } }
 * // Discard tool from opponent's active creature
 */
export type ToolDiscardEffect<TContextualRefs extends string = string> = {
    type: 'tool-discard';
    target: FieldTarget<TContextualRefs>;
};

/**
 * Represents an effect that discards the stadium in play to the discard pile of the player who played it.
 * @property {string} type - Always 'stadium-discard' to identify this effect type
 * @example { type: 'stadium-discard' }
 * // Discard the stadium in play
 */
export type StadiumDiscardEffect = {
    type: 'stadium-discard';
};

/**
 * Represents an effect that removes status conditions from target creatures.
 * @property {string} type - Always 'status-recovery' to identify this effect type
 * @property {FieldTarget} target - The creature(s) to recover from status conditions
 * @property {StatusCondition[]} [conditions] - Optional specific conditions to remove; if not specified, removes all
 * @example { type: 'status-recovery', target: { type: 'fixed', player: 'self', position: 'active' } }
 * // Remove all status conditions from your active creature
 * @example { type: 'status-recovery', target: { type: 'fixed', player: 'self', position: 'active' }, conditions: ['poison', 'burn'] }
 * // Remove poison and burn from your active creature
 */
export type StatusRecoveryEffect<TContextualRefs extends string = string> = {
    type: 'status-recovery';
    target: FieldTarget<TContextualRefs>;
    conditions?: StatusCondition[];
};

/**
 * Represents an effect that prevents status conditions from being applied.
 * @property {string} type - Always 'status-prevention' to identify this effect type
 * @property {FieldTargetCriteria} target - Criteria for which creatures are protected (evaluated passively)
 * @property {StatusCondition[]} [conditions] - Optional specific conditions to prevent; if not specified, prevents all
 * @property {Duration} duration - How long the prevention lasts
 * @example { type: 'status-prevention', target: { player: 'self', position: 'active' }, duration: 'this-turn' }
 * // Your active creature cannot receive any status conditions this turn
 * @example { type: 'status-prevention', target: { player: 'self' }, conditions: ['poison', 'burn'], duration: 'until-end-of-next-turn' }
 * // Your creatures cannot be poisoned or burned until end of next turn
 */
export type StatusPreventionEffect = {
    type: 'status-prevention';
    target: FieldTargetCriteria;
    conditions?: StatusCondition[];
    duration: Duration;
};

/**
 * Represents an effect that discards cards from hand and draws new ones.
 * Only usable by the current player (self only).
 * @property {string} type - Always 'swap-cards' to identify this effect type
 * @property {EffectValue} discardAmount - The number of cards to discard from hand
 * @property {EffectValue} drawAmount - The number of cards to draw
 * @property {number} [maxDrawn] - Optional maximum number of cards that can be drawn (caps the draw)
 * @example { type: 'swap-cards', discardAmount: { type: 'constant', value: 2 }, drawAmount: { type: 'constant', value: 2 } }
 * // Discard 2 cards and draw 2 cards
 * @example { type: 'swap-cards', discardAmount: { type: 'constant', value: 1 }, drawAmount: { type: 'constant', value: 3 }, maxDrawn: 2 }
 * // Discard 1 card and draw up to 2 cards
 */
export type SwapCardsEffect = {
    type: 'swap-cards';
    discardAmount: EffectValue;
    drawAmount: EffectValue;
    maxDrawn?: number;
};

/**
 * Represents an effect that removes field cards to deck, hand, or discard.
 * Always includes all attached tools and evolution stack.
 * @property {string} type - Always 'remove-field-card' to identify this effect type
 * @property {FieldTarget} target - The creature(s) to remove
 * @property {'deck' | 'hand' | 'discard'} destination - Where to move the card(s)
 * @example { type: 'remove-field-card', target: { type: 'fixed', player: 'opponent', position: 'active' }, destination: 'hand' }
 * // Remove opponent's active creature with all tools and evolutions to their hand
 * @example { type: 'remove-field-card', target: { type: 'all-matching', criteria: { player: 'opponent', location: 'field' }}, destination: 'discard' }
 * // Remove all opponent's field creatures to discard
 */
export type RemoveFieldCardEffect<TContextualRefs extends string = string> = {
    type: 'remove-field-card';
    target: FieldTarget<TContextualRefs>;
    destination: FieldCardDestination;
};

/**
 * Where a creature's cards go when it leaves the field.
 */
export type FieldCardDestination = 'deck' | 'hand' | 'discard';

/**
 * Represents an effect that pulls an evolution from deck and immediately evolves the target.
 * @property {string} type - Always 'pull-evolution' to identify this effect type
 * @property {FieldTarget} target - The creature(s) to evolve
 * @property {CreatureCardCriteria} [evolutionCriteria] - Criteria for the evolution to pull
 * @property {boolean} [skipRestrictions] - If true, skips normal evolution restrictions
 * @example { type: 'pull-evolution', target: { type: 'fixed', player: 'self', position: 'active' }, evolutionCriteria: { cardType: 'creature', stage: 2 } }
 * // Pull a stage 2 evolution from deck and evolve your active creature
 */
export type PullEvolutionEffect<TContextualRefs extends string = string> = {
    type: 'pull-evolution';
    target: FieldTarget<TContextualRefs>;
    evolutionCriteria?: CardCriteria;
    skipRestrictions?: boolean;
};


/**
 * Limits a modifier to while a condition holds, e.g. "as long as this creature has any energy attached".
 * @property {EffectValue} condition - Evaluated each time the modifier is queried; it applies while this is
 *   non-zero, and always when omitted
 * @example { type: 'retreat-cost-modification', operation: 'set', amount: { type: 'constant', value: 0 }, condition: { type: 'count', countType: 'energy', fieldCriteria: { isSource: true } }, target: { isSource: true }, duration: { type: 'while-in-play' } }
 * // This creature has no retreat cost while it has any energy attached
 */
export type ModifierCondition = {
    condition?: EffectValue;
};

/**
 * Modifier effects that can be limited by a `condition`. HP bonuses and ability suppression can't be: they are applied by the field
 * controller (for knockouts and damage caps), which can't evaluate effect values - which is also why an HP
 * bonus's amount has to be a constant.
 */
type ConditionalModifierEffect =
    | PreventDamageEffect
    | DamageReductionEffect
    | RetreatPreventionEffect
    | EvolutionFlexibilityEffect
    | DamageBoostEffect
    | RetreatCostModificationEffect
    | PreventPlayingEffect
    | PreventAttackEffect
    | PreventEnergyAttachmentEffect
    | AttackEnergyCostModifierEffect
    | StatusPreventionEffect;

/**
 * Modifier effects that can be passive and last over time.
 * These effects change values or prevent actions and are queried when needed.
 * All modifier effects use FieldTargetCriteria for passive criteria-based matching at query time.
 */
export type ModifierEffect =
    | (ConditionalModifierEffect & ModifierCondition)
    | HpBonusEffect
    | AbilitySuppressionEffect;

/**
 * Represents an effect that registers a passive modifier effect.
 * A single wrapper type for all passive/modifier effects that persist over time.
 * @property {string} type - Always 'passive' to identify this effect type
 * @property {ModifierEffect} modifier - The underlying modifier effect to register
 * @example { type: 'passive', modifier: { type: 'damage-reduction', amount: { type: 'constant', value: 20 }, damageSource: { player: 'opponent' }, target: { player: 'self', position: 'active' }, duration: { type: 'while-in-play' } } }
 * // Register a passive damage reduction of 20 while in play
 */
export type RegisterPassiveEffect = {
    type: 'passive';
    modifier: ModifierEffect;
};

/**
 * Union type representing all possible effects that can be applied in the game.
 *
 * `TRefs extends string = string` — constrains which contextual `reference` values
 * are valid in effects that use `FieldTarget<TRefs>`.  The default `string` is
 * permissive (suitable for framework/handler code).  Card-definition containers
 * pass a specific `TRefs` derived from `TriggerContextualRefs` to enforce
 * compile-time correctness.
 *
 * Examples:
 *  `Effect<never>`       — no contextual refs allowed (items, supporters, stadiums)
 *  `Effect<'defender'>`  — only 'defender' ref (attack effects)
 *  `Effect<'attacker'>`  — only 'attacker' ref (damaged / before-knockout triggers)
 */
export type Effect<TContextualRefs extends string = string> =
    | ImmediateEffect<TContextualRefs>
    | DelayedEffect<TContextualRefs>
    | RegisterPassiveEffect;

/**
 * Closes an attack: lands all the damage the attack gathered, then processes what that damage triggers, any knockouts
 * and the attack's result. Engine-internal: it is not part of `Effect`, so card data cannot declare it. The engine appends it as the last effect of an attack's own
 * effects (see `ExecutableEffect`), so it waits for every effect before it, including ones that wait on a player's choice.
 * @property {string} type - Always 'settle-attack' to identify this effect type
 * @property {string} attackerName - Name of the attacking creature, for the attack's result message
 * @property {string} attackName - Name of the attack, for the attack's result message
 */
export type SettleAttackEffect = {
    type: 'settle-attack';
    attackerName: string;
    attackName: string;
};

/** Effects only the engine creates; card data cannot declare them */
export type InternalEffect = SettleAttackEffect;

/** Anything the engine can run: the effects cards declare, and the engine's own */
export type ExecutableEffect = Effect | InternalEffect;

/**
 * Represents an effect that requires target selection before it can be applied.
 * These effects are stored in a pending state until the target is selected.
 * @property {number} sourcePlayer - The player who initiated the effect
 * @property {string} effectName - The name of the effect (for display purposes)
 */
export type PendingTargetEffect = (HpEffect | StatusEffect) & { sourcePlayer: number; effectName: string };
