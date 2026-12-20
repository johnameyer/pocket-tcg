import { EnergyRequirementType } from '../energy-types.js';
import { NumberFilter } from './number-filter.js';


/**
 * Base criteria shared by all card types.
 */
export type BaseCardCriteria = {
    /** Specific card names (exact match) */
    names?: string[];
    /** Card names that never match (exact match), e.g. a card excluding copies of itself */
    excludeNames?: string[];
};

/**
 * Criteria for tool cards.
 */
export type ToolCardCriteria = BaseCardCriteria & {
    cardType: 'tool';
};

/**
 * Criteria for supporter cards.
 */
export type SupporterCardCriteria = BaseCardCriteria & {
    cardType: 'supporter';
};

/**
 * Criteria for item cards.
 */
export type ItemCardCriteria = BaseCardCriteria & {
    cardType: 'item';
};

/**
 * Criteria for stadium cards.
 */
export type StadiumCardCriteria = BaseCardCriteria & {
    cardType: 'stadium';
};

/**
 * Represents criteria for creature cards (from card definition).
 * Used for filtering creatures by their card properties in any location.
 */
export type CreatureCardCriteria = {
    name?: string[];
    stage?: NumberFilter;
    maxHp?: NumberFilter;
    retreatCost?: NumberFilter;
    previousStageName?: string;
    /** The creature's type, including colorless */
    isType?: EnergyRequirementType;
    /** true = has any Ability, false = has none, string = Ability name matches exactly */
    hasAbility?: boolean | string;
    /** string or array of strings — creature must have a move with that exact name */
    hasAttack?: string | string[];
    /** string or array of strings — creature name must match at least one */
    hasName?: string | string[];
    attributes?: {
        ex?: boolean;
        mega?: boolean;
        ultraBeast?: boolean;
        future?: boolean;
        ancient?: boolean;
    };
};

/**
 * Criteria for creature cards (by card type).
 * Can optionally include creature-specific property filters.
 */
export type CreatureCardTypeCriteria = BaseCardCriteria & CreatureCardCriteria & {
    cardType: 'creature';
};

/**
 * Criteria for trainer cards (items or supporters).
 */
export type TrainerCardCriteria = BaseCardCriteria & {
    cardType: 'trainer';
};

/**
 * Represents criteria for targeting cards in hand, deck, or discard.
 * Used to filter which cards can be selected.
 */
export type CardCriteria = CreatureCardTypeCriteria | CreatureCardCriteria | ToolCardCriteria | SupporterCardCriteria | ItemCardCriteria | StadiumCardCriteria | TrainerCardCriteria;
