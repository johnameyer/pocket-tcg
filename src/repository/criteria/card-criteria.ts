import { CreatureType } from '../energy-types.js';
import { NameFilter } from './name-filter.js';
import { NumberFilter } from './number-filter.js';


/**
 * Base criteria shared by all card types.
 */
export type BaseCardCriteria = {
    /** The card's name must match (case-sensitive): an exact list or a substring */
    names?: NameFilter;
    /** The card's name must not match (case-sensitive), e.g. a card excluding copies of itself */
    excludeNames?: NameFilter;
};

/**
 * Criteria matching cards of any type by name alone.
 */
export type NameCardCriteria = BaseCardCriteria;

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
export type CreatureCardCriteria = BaseCardCriteria & {
    stage?: NumberFilter;
    maxHp?: NumberFilter;
    retreatCost?: NumberFilter;
    previousStageName?: string;
    /** The creature's type, including colorless */
    isType?: CreatureType;
    /** true = has any Ability, false = has none, string = Ability name matches exactly */
    hasAbility?: boolean | string;
    /** string or array of strings — creature must have a move with that exact name */
    hasAttack?: string | string[];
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
export type CreatureCardTypeCriteria = CreatureCardCriteria & {
    cardType: 'creature';
};

/**
 * Criteria for trainer cards (items, supporters, tools or stadiums: every card that is not a creature).
 */
export type TrainerCardCriteria = BaseCardCriteria & {
    cardType: 'trainer';
};

/**
 * Represents criteria for targeting cards in hand, deck, or discard.
 * Used to filter which cards can be selected.
 */
export type CardCriteria = CreatureCardTypeCriteria | CreatureCardCriteria | NameCardCriteria | ToolCardCriteria | SupporterCardCriteria | ItemCardCriteria | StadiumCardCriteria | TrainerCardCriteria;
