import { CountValue, EffectValue, StadiumCriteria } from '../repository/effect-value-types.js';
import { Controllers } from '../controllers/controllers.js';
import { EnergyRequirementType } from '../repository/energy-types.js';
import { FieldCriteria, FieldTargetCriteria } from '../repository/criteria/field-target-criteria.js';
import { AllMatchingFieldTarget } from '../repository/targets/field-target.js';
import { CardZone } from '../repository/targets/card-target.js';
import { CardCriteria } from '../repository/criteria/card-criteria.js';
import { HandlerData } from '../game-handler.js';
import { CardRepository } from '../repository/card-repository.js';
import { EnergyController } from '../controllers/energy-controller.js';
import { StadiumState } from '../controllers/stadium-controller.js';
import { KnockoutController } from '../controllers/knockout-controller.js';
import { toFieldCard, getFieldInstanceId, getCurrentInstanceId } from '../utils/field-card-utils.js';
import { getRelativePlayer } from '../utils/player-target-utils.js';
import { EffectContext, isTriggerContext } from './effect-context.js';
import { FieldTargetResolver } from './target-resolvers/field-target-resolver.js';
import { CardTargetResolver } from './target-resolvers/card-target-resolver.js';
import { CardCriteriaFilter } from './filters/card-criteria-filter.js';
import { NameFilter } from './filters/name-filter.js';
import { FieldTargetCriteriaFilter } from './filters/field-target-criteria-filter.js';

// TODO remove
/**
 * Gets the creature instance from a resolved target.
 * 
 * @param controllers Game controllers
 * @param playerId Player ID
 * @param fieldIndex creature index (0 for active, 1+ for bench)
 * @returns The creature instance or undefined if not found
 */
export function getCreatureFromTarget(
    controllers: Controllers,
    playerId: number,
    fieldIndex: number,
) {
    return controllers.field.getCardByPosition(playerId, fieldIndex);
}

/**
 * Gets the opponent player ID based on the source player.
 * Useful for effects that target the opponent by default.
 */
export function getOpponentPlayerId(controllers: Controllers, context: EffectContext): number {
    return getRelativePlayer('opponent', context.sourcePlayer);
}

/**
 * Determines if a target is the active creature.
 * Returns true if the target creature index is 0 (active position).
 */
export function isTargetActiveCreature(targetCreatureIndex: number): boolean {
    return targetCreatureIndex === 0;
}

/**
 * Gets the bench index from a creature index.
 * creature index 0 is active, 1+ are bench positions.
 * Returns -1 if the creature is active (not on bench).
 */
export function getBenchIndexFromcreatureIndex(fieldIndex: number): number {
    return fieldIndex > 0 ? fieldIndex - 1 : -1;
}

// New context-based function
export function getEffectValue(effectValue: EffectValue, controllers: Controllers, context: EffectContext): number {
    if (effectValue.type === 'constant') {
        return effectValue.value;
    } else if (effectValue.type === 'moved-count') {
        return context.movedCount ?? 0;
    } else if (effectValue.type === 'player-context-resolved') {
        // Determine player ID based on playerContext
        const playerIdToUse = getRelativePlayer(effectValue.playerContext, context.sourcePlayer);
        
        switch (effectValue.source) {
            case 'hand-size': {
                const handSize = controllers.hand.getHandSize(playerIdToUse);
                return handSize !== null && handSize !== undefined ? handSize : 0;
            }
            case 'points-to-win': {
                const currentPoints = controllers.points.get(playerIdToUse);
                const pointsValue = currentPoints !== null && currentPoints !== undefined ? currentPoints : 0;
                return Math.max(1, 3 - pointsValue);
            }
            case 'current-points': {
                const currentPoints = controllers.points.get(playerIdToUse);
                return currentPoints !== null && currentPoints !== undefined ? currentPoints : 0;
            }
            default:
                return 0;
        }
    } else if (effectValue.type === 'hand-shortfall') {
        const playerIdToUse = getRelativePlayer(effectValue.playerContext, context.sourcePlayer);
        const fullHand = Math.min(effectValue.size, controllers.hand.getMaxSize());
        return Math.max(0, fullHand - controllers.hand.getHandSize(playerIdToUse));
    } else if (effectValue.type === 'multiplication') {
        const baseValue = getEffectValue(effectValue.base, controllers, context);
        const multiplierValue = getEffectValue(effectValue.multiplier, controllers, context);
        return baseValue * multiplierValue;
    } else if (effectValue.type === 'coin-flip') {
        const rawFlipCount = effectValue.flipCount ?? 1;
        const flipCount = typeof rawFlipCount === 'number' ? rawFlipCount : getEffectValue(rawFlipCount, controllers, context);
        let total = 0;
        for (let i = 0; i < flipCount; i++) {
            const isHeads = controllers.coinFlip.performCoinFlip();
            total += isHeads ? effectValue.headsValue : effectValue.tailsValue;
        }
        return total;
    } else if (effectValue.type === 'flip-until-tails') {
        return flipUntilTails(effectValue.headsValue, controllers);
    } else if (effectValue.type === 'addition') {
        return effectValue.values.reduce((sum: number, value: EffectValue) => sum + getEffectValue(value, controllers, context), 0);
    } else if (effectValue.type === 'conditional') {
        const conditionMet = evaluateConditionWithContext(effectValue.condition, controllers, context);
        return conditionMet 
            ? getEffectValue(effectValue.trueValue, controllers, context) 
            : getEffectValue(effectValue.falseValue, controllers, context);
    } else if (effectValue.type === 'comparison') {
        const leftValue = getEffectValue(effectValue.left, controllers, context);
        const rightValue = getEffectValue(effectValue.right, controllers, context);
        let conditionMet: boolean;
        switch (effectValue.operator) {
            case '>': conditionMet = leftValue > rightValue; break;
            case '<': conditionMet = leftValue < rightValue; break;
            case '>=': conditionMet = leftValue >= rightValue; break;
            case '<=': conditionMet = leftValue <= rightValue; break;
            case '==': conditionMet = leftValue === rightValue; break;
            default: {
                const exhaustiveCheck: never = effectValue.operator;
                throw new Error(`Unknown comparison operator: ${exhaustiveCheck}`);
            }
        }
        return conditionMet
            ? getEffectValue(effectValue.trueValue, controllers, context)
            : getEffectValue(effectValue.falseValue, controllers, context);
    } else if (effectValue.type === 'count') {
        return getCountValue(effectValue, controllers, context);
    } else if (effectValue.type === 'stadium-in-play') {
        return stadiumInPlay(effectValue.criteria, controllers.stadium.getActiveStadium(), context.sourcePlayer);
    }
    
    return 0;
}

/**
 * Upper bound on flips for 'flip-until-tails' values so that a rigged coin (e.g. mocked or
 * manipulated to always land heads) cannot loop forever. A fair coin reaches this with
 * probability 2^-100, so in practice the cap only matters for rigged coins.
 */
export const MAX_UNTIL_TAILS_FLIPS = 100;

/**
 * Flips until the first tails (or MAX_UNTIL_TAILS_FLIPS heads), summing headsValue for each heads.
 */
function flipUntilTails(headsValue: number, controllers: Controllers): number {
    let total = 0;
    for (let i = 0; i < MAX_UNTIL_TAILS_FLIPS; i++) {
        if (!controllers.coinFlip.performCoinFlip()) {
            return total;
        }
        total += headsValue;
    }
    return total;
}

/**
 * Resolves a count value by counting matching cards/energy/damage based on criteria.
 */
function getCountValue(countValue: CountValue, controllers: Controllers, context: EffectContext): number {
    if (countValue.countType === 'field') {
        // Count field cards matching criteria using FieldTargetResolver
        return countFieldCards(countValue.criteria, controllers, context);
    } else if (countValue.countType === 'energy') {
        // Count energy on field cards matching criteria
        return countEnergy(countValue.fieldCriteria, countValue.energyCriteria, controllers, context);
    } else if (countValue.countType === 'card') {
        // Count cards in hand/deck/discard matching criteria using CardTargetResolver
        return countCards(countValue.player, countValue, countValue.criteria, controllers, context);
    } else if (countValue.countType === 'damage') {
        // Count damage on a specific creature
        return countDamage(countValue.fieldCriteria, controllers, context);
    } else if (countValue.countType === 'knockout') {
        return controllers.knockouts.count(countValue, context.sourcePlayer, controllers.turn.get(), controllers.cardRepository.cardRepository);
    }
    return 0;
}

/**
 * Whether a Stadium matching the criteria is in play (1) or not (0).
 * Takes the stadium state directly since the Stadium is public to both the controllers and handler views.
 */
function stadiumInPlay(criteria: StadiumCriteria | undefined, activeStadium: StadiumState['activeStadium'], sourcePlayer: number): number {
    if (!activeStadium) {
        return 0;
    }
    if (criteria?.player === 'self' && activeStadium.owner !== sourcePlayer
        || criteria?.player === 'opponent' && activeStadium.owner === sourcePlayer) {
        return 0;
    }
    if (criteria?.names !== undefined && !NameFilter.matches(activeStadium.name, criteria.names)
        || criteria?.excludeNames !== undefined && NameFilter.matches(activeStadium.name, criteria.excludeNames)) {
        return 0;
    }
    return 1;
}

/**
 * Counts field cards matching the given criteria using FieldTargetResolver.
 */
function countFieldCards(criteria: FieldTargetCriteria, controllers: Controllers, context: EffectContext): number {
    // Use FieldTargetResolver with an all-matching target to get all matching creatures
    const target: AllMatchingFieldTarget = {
        type: 'all-matching',
        criteria: criteria,
    };
    
    const result = FieldTargetResolver.resolveTarget(target, controllers, context);
    
    if (result.type === 'all-matching') {
        return result.targets.length;
    }
    
    return 0;
}

/**
 * Counts energy on field cards matching criteria.
 */
function countEnergy(
    fieldCriteria: FieldTargetCriteria,
    energyCriteria: { energyTypes?: EnergyRequirementType[] } | undefined,
    controllers: Controllers,
    context: EffectContext,
): number {
    // First, get all matching field cards using FieldTargetResolver
    const target: AllMatchingFieldTarget = {
        type: 'all-matching',
        criteria: fieldCriteria,
    };
    
    const result = FieldTargetResolver.resolveTarget(target, controllers, context);
    
    if (result.type !== 'all-matching') {
        return 0;
    }
    
    // Count energy on each matching creature
    let totalEnergy = 0;
    for (const { playerId, fieldIndex } of result.targets) {
        const fieldInstanceId = controllers.field.getFieldInstanceId(playerId, fieldIndex);
        if (fieldInstanceId) {
            const energyState = controllers.energy.getAttachedEnergyByInstance(fieldInstanceId);
            if (energyState) {
                if (energyCriteria?.energyTypes) {
                    // Count only specific energy types
                    for (const energyType of energyCriteria.energyTypes) {
                        totalEnergy += energyState[energyType] || 0;
                    }
                } else {
                    // Count all energy
                    totalEnergy += Object.values(energyState).reduce((sum: number, count: number) => sum + count, 0);
                }
            }
        }
    }
    
    return totalEnergy;
}

/**
 * Counts cards in a specific location matching criteria using CardTargetResolver.
 */
function countCards(
    player: 'self' | 'opponent',
    zone: CardZone,
    criteria: CardCriteria | undefined,
    controllers: Controllers,
    context: EffectContext,
): number {
    const playerId = getRelativePlayer(player, context.sourcePlayer);

    // Use CardTargetResolver to get the cards in the zone (narrowed to a deck window, if any)
    const cards = CardTargetResolver.getCardsInZone(playerId, zone, controllers, context);
    
    // Filter by criteria if provided
    if (criteria) {
        const filtered = CardCriteriaFilter.filter(cards, criteria, controllers.cardRepository.cardRepository);
        return filtered.length;
    }
    
    return cards.length;
}

/**
 * Counts damage on a creature matching criteria.
 */
function countDamage(fieldCriteria: FieldTargetCriteria, controllers: Controllers, context: EffectContext): number {
    // Use FieldTargetResolver to find the matching creature
    const target: AllMatchingFieldTarget = {
        type: 'all-matching',
        criteria: fieldCriteria,
    };
    
    const result = FieldTargetResolver.resolveTarget(target, controllers, context);
    
    if (result.type === 'all-matching' && result.targets.length > 0) {
        // For damage counting, typically we want the first matching creature
        const { playerId, fieldIndex } = result.targets[0];
        const card = controllers.field.getCardByPosition(playerId, fieldIndex);
        if (card) {
            return card.damageTaken || 0;
        }
    }
    
    return 0;
}

/**
 * Evaluates field criteria against the creature an effect comes from: the attacker for attacks,
 * the creature with the ability for abilities and the creature that owns the trigger for triggers.
 * Played cards (supporters, items, tools and stadiums) have no creature of their own, so a
 * condition there is a card data error and throws.
 */
export function evaluateConditionWithContext(condition: FieldCriteria, controllers: Controllers, context: EffectContext): boolean {
    const fieldIndex = getContextCreaturePosition(controllers, context);
    const card = controllers.field.getRawCardByPosition(context.sourcePlayer, fieldIndex)!;
    const fieldInstanceId = controllers.field.getFieldInstanceId(context.sourcePlayer, fieldIndex)!;
    const tool = controllers.tools.getAttachedTool(fieldInstanceId);
    // The filter looks attachments up by the card's own instance id, which differs from the field instance id once evolved
    return FieldTargetCriteriaFilter.matchesFieldCriteria(
        condition,
        card,
        controllers.cardRepository.cardRepository,
        { [card.instanceId]: controllers.energy.getAttachedEnergyByInstance(fieldInstanceId) },
        tool ? { [card.instanceId]: tool } : {},
        controllers.statusEffects.getActiveStatusEffects(context.sourcePlayer),
        fieldIndex,
    );
}

/**
 * Finds the field position of the creature an effect comes from on the source player's field.
 */
function getContextCreaturePosition(controllers: Controllers, context: EffectContext): number {
    let instanceId: string;
    if (context.type === 'attack') {
        instanceId = context.attackerInstanceId;
    } else if (context.type === 'ability') {
        instanceId = context.creatureInstanceId;
    } else if (isTriggerContext(context)) {
        instanceId = context.sourceInstanceId;
    } else {
        throw new Error(`${context.effectName} has no creature to evaluate a condition against`);
    }

    const fieldSize = controllers.field.getCards(context.sourcePlayer).length;
    for (let fieldIndex = 0; fieldIndex < fieldSize; fieldIndex++) {
        const card = controllers.field.getInstancedCardByPosition(context.sourcePlayer, fieldIndex)!;
        if (getCurrentInstanceId(card) === instanceId || getFieldInstanceId(card) === instanceId) {
            return fieldIndex;
        }
    }
    throw new Error(`Creature ${instanceId} for ${context.effectName} is not on the field`);
}

/**
 * Resolves the values used by passive costs from a handler view, so that handlers and the event handler agree.
 * Only constants, arithmetic, comparisons and field / energy / knockout counts and Stadium presence can be read from a view (see `isResolvableFromView`).
 */
export function getEffectValueFromView(effectValue: EffectValue, handlerData: HandlerData, cardRepository: CardRepository, sourcePlayer: number): number {
    const evaluate = (value: EffectValue) => getEffectValueFromView(value, handlerData, cardRepository, sourcePlayer);
    const matchingCreatures = (criteria: FieldTargetCriteria) => handlerData.field.creatures.flatMap((creatures, playerId) => {
        const isOwn = playerId === sourcePlayer;
        if (criteria.player === 'self' && !isOwn || criteria.player === 'opponent' && isOwn) {
            return [];
        }
        return creatures.filter((creature, fieldIndex) => FieldTargetResolver.creatureMatchesCriteria(toFieldCard(creature), criteria, handlerData, cardRepository, playerId, fieldIndex));
    });

    if (effectValue.type === 'constant') {
        return effectValue.value;
    }
    if (effectValue.type === 'multiplication') {
        return evaluate(effectValue.base) * evaluate(effectValue.multiplier);
    }
    if (effectValue.type === 'addition') {
        return effectValue.values.reduce((sum, value) => sum + evaluate(value), 0);
    }
    if (effectValue.type === 'comparison') {
        const compare = { '>': (a: number, b: number) => a > b, '<': (a: number, b: number) => a < b, '>=': (a: number, b: number) => a >= b, '<=': (a: number, b: number) => a <= b, '==': (a: number, b: number) => a === b };
        return compare[effectValue.operator](evaluate(effectValue.left), evaluate(effectValue.right))
            ? evaluate(effectValue.trueValue)
            : evaluate(effectValue.falseValue);
    }
    if (effectValue.type === 'count' && effectValue.countType === 'field') {
        return matchingCreatures(effectValue.criteria).length;
    }
    if (effectValue.type === 'count' && effectValue.countType === 'energy') {
        const energyTypes = effectValue.energyCriteria?.energyTypes;
        return matchingCreatures(effectValue.fieldCriteria).reduce((sum, creature) => {
            const attached = EnergyController.getAttachedEnergyByInstance(handlerData.energy, getFieldInstanceId(creature));
            const counted = energyTypes ? energyTypes.map(type => attached[type]) : Object.values(attached);
            return sum + counted.reduce((total, count) => total + count, 0);
        }, 0);
    }
    if (effectValue.type === 'stadium-in-play') {
        return stadiumInPlay(effectValue.criteria, handlerData.stadium.activeStadium, sourcePlayer);
    }
    if (effectValue.type === 'count' && effectValue.countType === 'knockout') {
        return KnockoutController.count(handlerData.knockouts, handlerData.turnCounter, handlerData.turn, sourcePlayer, effectValue, cardRepository);
    }
    throw new Error(`Cannot resolve ${effectValue.type} value from a handler view`);
}

/**
 * Evaluates a count that card data gives either as a fixed number or as an EffectValue; counts never go below 0.
 */
export function resolveCount(count: number | EffectValue, controllers: Controllers, context: EffectContext): number {
    return Math.max(0, typeof count === 'number' ? count : getEffectValue(count, controllers, context));
}

/**
 * Whether a value depends on what earlier effects in the same sequence did, which a view taken before they
 * happen can't know.
 */
export function dependsOnEarlierEffects(effectValue: number | EffectValue): boolean {
    if (typeof effectValue === 'number') {
        return false;
    }
    switch (effectValue.type) {
        case 'moved-count':
            return true;
        case 'multiplication':
            return dependsOnEarlierEffects(effectValue.base) || dependsOnEarlierEffects(effectValue.multiplier);
        case 'addition':
            return effectValue.values.some(dependsOnEarlierEffects);
        case 'conditional':
            return dependsOnEarlierEffects(effectValue.trueValue) || dependsOnEarlierEffects(effectValue.falseValue);
        case 'comparison':
            return [ effectValue.left, effectValue.right, effectValue.trueValue, effectValue.falseValue ].some(dependsOnEarlierEffects);
        case 'coin-flip':
            return effectValue.flipCount !== undefined && dependsOnEarlierEffects(effectValue.flipCount);
        default:
            return false;
    }
}

/**
 * Whether a value is known ahead of time from a handler view, i.e. `getEffectValueFromView` can evaluate it.
 * Values left to chance (coin flips) or to the effect's context are not.
 */
export function isResolvableFromView(effectValue: EffectValue): boolean {
    switch (effectValue.type) {
        case 'constant':
            return true;
        case 'addition':
            return effectValue.values.every(isResolvableFromView);
        case 'multiplication':
            return isResolvableFromView(effectValue.base) && isResolvableFromView(effectValue.multiplier);
        case 'comparison':
            return [ effectValue.left, effectValue.right, effectValue.trueValue, effectValue.falseValue ].every(isResolvableFromView);
        case 'count':
            return effectValue.countType === 'field' || effectValue.countType === 'energy' || effectValue.countType === 'knockout';
        case 'stadium-in-play':
            return true;
        default:
            return false;
    }
}

/**
 * Evaluates a count from a handler view, for deciding whether an effect can be applied.
 * Counts the view can't evaluate (random values like coin flips, or hidden information) are taken as 1,
 * the smallest count that still does something: playability stays optimistic, and should the count come out as 0
 * when the effect resolves the effect does nothing.
 */
export function getCountFromView(count: number | EffectValue, handlerData: HandlerData, cardRepository: CardRepository, sourcePlayer: number): number {
    if (typeof count === 'number') {
        return count;
    }
    return isResolvableFromView(count) ? Math.max(0, getEffectValueFromView(count, handlerData, cardRepository, sourcePlayer)) : 1;
}
