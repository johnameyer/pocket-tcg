import { Effect, RegisterPassiveEffect } from './effect-types.js';
import { EffectValue } from './effect-value-types.js';
import { CreatureType } from './energy-types.js';
import { FieldPosition } from './criteria/field-target-criteria.js';

/**
 * Type for operation types in effects.
 */
export type OperationType = 'heal' | 'damage' | 'attach' | 'discard';

/**
 * Whose turn a phase trigger (end of turn, start of turn, checkup) activates on, relative to the trigger's owner:
 * `own` on the owner's turn, `opponent` on the opponent's turn, `each` on every turn.
 */
export type TurnScope = 'own' | 'opponent' | 'each';

/**
 * Whose perspective the effects of a phase trigger resolve from, i.e. who `self` is: the trigger's `owner`
 * (the default; "you" / "your opponent" read relative to the card) or the `turn-player` whose turn it is
 * ("that player" / "their" for cards that act for each player's turn).
 */
export type TurnPerspective = 'owner' | 'turn-player';

/**
 * Represents a trigger condition that determines when an effect should activate.
 */
export type Trigger =
    | { type: 'manual', unlimited: boolean }
    /** `firstTurnOnly`: only at the end of the owner's own first turn, whether they went first or second */
    | { type: 'end-of-turn', turn: TurnScope, perspective?: TurnPerspective, firstTurnOnly?: boolean }
    | { type: 'damaged' }
    | { type: 'passive' }
    | { type: 'energy-attachment', energyType?: string }
    | { type: 'on-evolution' }
    | { type: 'start-of-turn', turn: TurnScope, perspective?: TurnPerspective }
    | { type: 'on-play', filterEvolution?: boolean }
    | { type: 'before-knockout' }
    | { type: 'on-checkup', turn: TurnScope, perspective?: TurnPerspective }
    | { type: 'on-retreat' }
    | { type: 'on-attack' };

/**
 * Maps each trigger type to the contextual `reference` values that are valid in
 * effects attached to that trigger.
 *
 * This type is the single source of truth for compile-time enforcement:
 *  - `CreatureAbility` and `ToolData` use it to constrain their `effects` arrays.
 *  - `ContextualFieldTarget<TRef>` rejects any `TRef` not in this map for that trigger.
 *
 * To add a new contextual reference, extend the relevant trigger entry here.
 */
export type TriggerContextualRefs = {
    manual: never;
    'end-of-turn': never;
    damaged: 'attacker';
    passive: never;
    'energy-attachment': 'trigger-target';
    'on-evolution': never;
    'start-of-turn': never;
    'on-play': never;
    'before-knockout': 'attacker';
    'on-checkup': never;
    'on-retreat': never;
    'on-attack': 'defender';
};

/**
 * Limits where on the field the creature with an ability (or holding a tool) has to be for it to work:
 * "as long as this creature is in the Active Spot", "if this creature is on your Bench".
 *
 * It applies the same way to every trigger: a manual ability can only be used, a triggered effect only
 * triggers, and a passive effect only applies while the creature is in that position — following the
 * creature as it retreats, is promoted or is switched. Without it, it works wherever the creature is.
 */
export type PositionGate = {
    requiredPosition?: FieldPosition;
};

// ---------------------------------------------------------------------------
// Helper: pair a single Trigger variant T with its correctly-typed effects
// ---------------------------------------------------------------------------
/** @internal Implementation detail for the CreatureAbility discriminated union */
type CreatureAbilityForTrigger<T extends Trigger> = PositionGate & {
    name: string;
    description?: string;
    trigger: T;
    effects: T['type'] extends 'passive'
        ? RegisterPassiveEffect[]
        : Effect<TriggerContextualRefs[T['type']]>[];
};

/**
 * Represents an ability that a creature can have.
 *
 * `CreatureAbility` is a discriminated union: the `trigger.type` discriminant
 * determines which contextual `reference` values are valid inside `effects`.
 * This is enforced at compile time via `TriggerContextualRefs`.
 */
export type CreatureAbility = {
    [K in Trigger['type']]: CreatureAbilityForTrigger<Extract<Trigger, { type: K }>>
}[Trigger['type']];

// ---------------------------------------------------------------------------
// Tool data — discriminated union on trigger presence/type
// ---------------------------------------------------------------------------
/** @internal Base fields shared by all ToolData variants */
type ToolDataBase = {
    templateId: string;
    name: string;
    description?: string;
};

/** @internal ToolData variant without a trigger (passive modifier effects only) */
type ToolDataNoTrigger = ToolDataBase & {
    effects: RegisterPassiveEffect[];
    trigger?: undefined;
};

/** @internal ToolData variant with a trigger */
type ToolDataWithTrigger<T extends Trigger> = ToolDataBase & PositionGate & {
    effects: Effect<TriggerContextualRefs[T['type']]>[];
    trigger: T;
};

/**
 * Represents a creature attack.
 */
export type CreatureAttack = {
    name: string;
    description?: string;
    damage: number | EffectValue;
    energyRequirements: EnergyRequirement[];
    /**
     * Attack effects may reference the `'defender'` contextual target
     * (the opposing active creature that is being attacked), or the `'attacker'`
     * contextual target (the creature performing the attack).
     */
    effects?: Effect<'defender' | 'attacker'>[];
};

/**
 * Represents energy requirements for attacks or abilities.
 */
export type EnergyRequirement = {
    type: string;
    amount: number;
};

/**
 * Represents a creature card.
 */
export type CreatureData = {
    templateId: string;
    name: string;
    maxHp: number;
    /** One type, or several for a creature that is more than one type at once; read it through `getCreatureTypes` */
    type: CreatureType | CreatureType[];
    weakness?: string;
    retreatCost: number;
    attacks: CreatureAttack[];
    ability?: CreatureAbility;
    stage?: number;
    previousStageName?: string;
    attributes?: {
        ex?: boolean;
        mega?: boolean;
        ultraBeast?: boolean;
        future?: boolean;
        ancient?: boolean;
    };
};

/**
 * Represents a supporter card.
 * Supporter effects have no execution context, so contextual refs are disallowed.
 */
export type SupporterData = {
    templateId: string;
    name: string;
    description?: string;
    effects: Effect<never>[];
};

/**
 * Represents an item card.
 * Item effects have no execution context, so contextual refs are disallowed.
 */
export type ItemData = {
    templateId: string;
    name: string;
    description?: string;
    effects: Effect<never>[];
};

/**
 * Represents a tool card.
 *
 * `ToolData` is a discriminated union on `trigger`:
 *  - when `trigger` is absent the `effects` are passive modifier effects (`Effect<never>`).
 *  - when `trigger` is present the `effects` are trigger effects whose allowed contextual
 *    refs are derived from `TriggerContextualRefs[trigger.type]`.
 */
export type ToolData =
    | ToolDataNoTrigger
    | { [K in Trigger['type']]: ToolDataWithTrigger<Extract<Trigger, { type: K }>> }[Trigger['type']];

/**
 * Represents a stadium card. Follows the same discriminated-union pattern as ToolData:
 *  - when `trigger` is absent the `effects` must be passive modifier effects.
 *  - when `trigger` is present the `effects` fire when the active player uses the stadium.
 *
 * Stadium effects have no execution context, so contextual refs are always `never`.
 */
export type StadiumData = {
    templateId: string;
    name: string;
    description?: string;
} & (
    | { effects: RegisterPassiveEffect[]; trigger?: undefined }
    | { effects: Effect<never>[]; trigger: Trigger }
);

/**
 * Union type for all card data types.
 */
export type CardData = CreatureData | SupporterData | ItemData | ToolData | StadiumData;

/**
 * Represents a single form in an evolution chain.
 */
export type EvolutionStackCard = {
    instanceId: string; // Instance ID of this specific form (from hand)
    templateId: string; // Card template ID
};

/**
 * Represents a field card with complete evolution history.
 * This is the internal state representation.
 */
export type InstancedFieldCard = {
    fieldInstanceId: string; // Unique ID that persists through evolution (for energy/tool attachment)
    evolutionStack: EvolutionStackCard[]; // Track all forms in evolution chain
    damageTaken: number;
    turnLastPlayed: number; // Track when a card was last played / added for evolution restrictions
};
