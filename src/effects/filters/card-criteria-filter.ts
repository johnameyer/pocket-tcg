import { BaseCardCriteria, CardCriteria, CreatureCardCriteria } from '../../repository/criteria/card-criteria.js';
import { CardRepository } from '../../repository/card-repository.js';
import { GameCard } from '../../controllers/card-types.js';
import { CreatureData } from '../../repository/card-types.js';
import { getCreatureTypes } from '../../utils/creature-utils.js';
import { NameFilter } from './name-filter.js';
import { NumberFilter } from './number-filter.js';

type CreatureProperty = Exclude<keyof CreatureCardCriteria, keyof BaseCardCriteria>;

type CreaturePropertyMatcher = (criteria: CreatureCardCriteria, creature: CreatureData, cardRepository: CardRepository) => boolean;

/**
 * Whether each card type criteria accepts a card. Typed over every `cardType` so a new one must be registered.
 */
const CARD_TYPE_MATCHERS: Record<Extract<CardCriteria, { cardType: string }>['cardType'], (card: GameCard) => boolean> = {
    creature: card => card.type === 'creature',
    tool: card => card.type === 'tool',
    supporter: card => card.type === 'supporter',
    item: card => card.type === 'item',
    stadium: card => card.type === 'stadium',
    trainer: card => card.type === 'item' || card.type === 'supporter',
};

const ATTRIBUTE_KEYS = [ 'ex', 'mega', 'ultraBeast', 'future', 'ancient' ] as const;

/**
 * How each creature property of the criteria is checked. Typed over every property so a new
 * criteria key cannot be added without defining how it matches.
 */
const CREATURE_PROPERTY_MATCHERS: Record<CreatureProperty, CreaturePropertyMatcher> = {
    stage: (criteria, creature, cardRepository) => criteria.stage === undefined
        || NumberFilter.matches(calculateStage(creature, cardRepository), criteria.stage),
    maxHp: (criteria, creature) => criteria.maxHp === undefined || NumberFilter.matches(creature.maxHp, criteria.maxHp),
    retreatCost: (criteria, creature) => criteria.retreatCost === undefined || NumberFilter.matches(creature.retreatCost, criteria.retreatCost),
    isType: (criteria, creature) => criteria.isType === undefined || getCreatureTypes(creature).includes(criteria.isType),
    attributes: (criteria, creature) => criteria.attributes === undefined
        || ATTRIBUTE_KEYS.every(key => criteria.attributes![key] === undefined || criteria.attributes![key] === !!creature.attributes?.[key]),
    previousStageName: (criteria, creature) => criteria.previousStageName === undefined
        || creature.previousStageName?.toLowerCase() === criteria.previousStageName.toLowerCase(),
    hasAbility: (criteria, creature) => {
        if (criteria.hasAbility === undefined) {
            return true;
        }
        return typeof criteria.hasAbility === 'string'
            ? creature.ability?.name === criteria.hasAbility
            : !!creature.ability === criteria.hasAbility;
    },
    hasAttack: (criteria, creature) => {
        if (criteria.hasAttack === undefined) {
            return true;
        }
        const wanted = Array.isArray(criteria.hasAttack) ? criteria.hasAttack : [ criteria.hasAttack ];
        return wanted.some(name => (creature.attacks ?? []).some(attack => attack.name === name));
    },
};

const CREATURE_PROPERTY_KEYS = Object.keys(CREATURE_PROPERTY_MATCHERS) as CreatureProperty[];

/**
 * Calculate the stage of a creature based on its evolution chain.
 * Stage 0 = Basic (no previousStageName)
 * Stage 1 = Evolves from Basic
 * Stage 2 = Evolves from Stage 1
 */
function calculateStage(cardData: CreatureData, cardRepository: CardRepository): number {
    if (!cardData.previousStageName) {
        return 0; // Basic creature
    }

    try {
        const prevStageData = cardRepository.getCreatureByName(cardData.previousStageName);
        if (!prevStageData.previousStageName) {
            return 1; // Stage 1 (evolves from Basic)
        }
        return 2; // Stage 2 (evolves from Stage 1)
    } catch (error) {
        return 0; // Default to Basic if can't resolve evolution chain
    }
}

/**
 * Filters cards based on criteria to enable pre-filtering before user selection.
 * This allows getting all cards from a location, then filtering by criteria,
 * then requiring selection if multiple options remain.
 * 
 * @example
 * // Get all hand cards, then filter by criteria
 * const allCards = CardTargetResolver.getCardsAtLocation(0, 'hand', controllers);
 * const filtered = CardCriteriaFilter.filter(allCards, criteria, cardRepository);
 * // Then return requires-selection with filtered cards
 */
export class CardCriteriaFilter {
    /**
     * Filters an array of cards based on the provided criteria.
     * 
     * @param cards The cards to filter
     * @param criteria The criteria to match against (optional)
     * @param cardRepository Card repository for looking up card details
     * @returns Array of cards matching the criteria
     */
    static filter(
        cards: GameCard[],
        criteria: CardCriteria | undefined,
        cardRepository: CardRepository,
    ): GameCard[] {
        if (!criteria || cards.length === 0) {
            return cards;
        }

        return cards.filter(card => this.matchesCriteria(card, criteria, cardRepository));
    }

    /**
     * Checks if a single card matches the given criteria: its name, its card type, then
     * (for creatures) its creature properties.
     * 
     * @param card The card to check
     * @param criteria The criteria to match against
     * @param cardRepository Card repository for looking up card details
     * @returns True if the card matches, false otherwise
     */
    private static matchesCriteria(
        card: GameCard,
        criteria: CardCriteria,
        cardRepository: CardRepository,
    ): boolean {
        if (!this.matchesNames(criteria, card, cardRepository)) {
            return false;
        }

        if ('cardType' in criteria && !CARD_TYPE_MATCHERS[criteria.cardType](card)) {
            return false;
        }

        if (card.type !== 'creature') {
            // Creature properties can only be satisfied by creature cards
            return !this.hasCreatureProperties(criteria);
        }

        return this.matchesCreatureProperties(criteria, card, cardRepository);
    }

    /**
     * Public method for evaluating creature criteria (name and creature properties) against a field creature.
     * Used by FieldTargetCriteriaFilter and other handlers.
     * 
     * @param criteria The creature criteria to evaluate
     * @param fieldCard The field creature to check
     * @param cardRepository Card repository
     * @returns True if the creature matches criteria
     */
    static evaluateCardCriteria(
        criteria: CreatureCardCriteria,
        fieldCard: { templateId: string },
        cardRepository: CardRepository,
    ): boolean {
        return this.matchesNames(criteria, fieldCard, cardRepository)
            && this.matchesCreatureProperties(criteria, fieldCard, cardRepository);
    }

    /**
     * Checks a card's name against the criteria's names / excludeNames filters.
     */
    private static matchesNames(
        criteria: BaseCardCriteria,
        card: { templateId: string },
        cardRepository: CardRepository,
    ): boolean {
        if (criteria.names === undefined && criteria.excludeNames === undefined) {
            return true;
        }

        const name = cardRepository.getCard(card.templateId).data.name;
        return (criteria.names === undefined || NameFilter.matches(name, criteria.names))
            && (criteria.excludeNames === undefined || !NameFilter.matches(name, criteria.excludeNames));
    }

    /**
     * Whether the criteria constrain any creature-only property.
     */
    private static hasCreatureProperties(criteria: BaseCardCriteria | CreatureCardCriteria): boolean {
        return CREATURE_PROPERTY_KEYS.some(key => (criteria as CreatureCardCriteria)[key] !== undefined);
    }

    /**
     * Checks every creature property named by the criteria against a creature's card data.
     */
    private static matchesCreatureProperties(
        criteria: BaseCardCriteria | CreatureCardCriteria,
        card: { templateId: string },
        cardRepository: CardRepository,
    ): boolean {
        try {
            const creatureData = cardRepository.getCreature(card.templateId);
            return CREATURE_PROPERTY_KEYS.every(key => CREATURE_PROPERTY_MATCHERS[key](criteria as CreatureCardCriteria, creatureData, cardRepository));
        } catch {
            return false;
        }
    }
}
