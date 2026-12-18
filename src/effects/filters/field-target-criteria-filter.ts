import { FieldTargetCriteria, FieldPosition } from '../../repository/targets/field-target.js';
import { CardRepository } from '../../repository/card-repository.js';
import { HandlerData } from '../../game-handler.js';
import { FieldCard } from '../../controllers/field-controller.js';
import { getFieldInstanceId } from '../../utils/field-card-utils.js';
import { EnergyRequirementType } from '../../repository/energy-types.js';
import { FieldCriteria } from '../../repository/criteria/field-target-criteria.js';
import { PassiveEffect } from '../../controllers/effect-controller.js';
import { getRelativePlayer } from '../../utils/player-target-utils.js';
import { CardCriteriaFilter } from './card-criteria-filter.js';

/**
 * Filters field cards (creatures) based on targeting criteria.
 * Enables pre-filtering of all creatures before user selection.
 * 
 * This separates the filtering logic from the targeting logic, allowing:
 * 1. Get all creatures from field
 * 2. Filter by criteria (position, type, condition)
 * 3. Show filtered options to user for selection
 * 
 * @example
 * // Get all field creatures, then filter by criteria
 * const allCreatures = controllers.field.getCards(playerId);
 * const filtered = FieldTargetCriteriaFilter.filter(
 *   allCreatures, 
 *   criteria, 
 *   handlerData, 
 *   cardRepository,
 *   playerId
 * );
 * // Then return requires-selection with filtered creatures
 */
export class FieldTargetCriteriaFilter {
    /**
     * Filters an array of field cards based on the provided criteria.
     * 
     * @param cards The field cards to filter
     * @param criteria The criteria to match against (optional)
     * @param handlerData Handler data for context
     * @param cardRepository Card repository for looking up card details
     * @param playerId The player ID for context (for evaluating conditions)
     * @returns Array of field cards matching the criteria
     */
    static filter(
        cards: (FieldCard | undefined)[],
        criteria: FieldTargetCriteria | undefined,
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
    ): Array<{ card: FieldCard; fieldIndex: number }> {
        const result: Array<{ card: FieldCard; fieldIndex: number }> = [];

        for (let fieldIndex = 0; fieldIndex < cards.length; fieldIndex++) {
            const card = cards[fieldIndex];
            if (!card) {
                continue;
            }

            if (!criteria || this.matchesCriteria(card, criteria, handlerData, cardRepository, playerId, fieldIndex)) {
                result.push({ card, fieldIndex });
            }
        }

        return result;
    }

    /**
     * Checks whether a field index is in a field position.
     *
     * @param position The position to match; any position matches when omitted
     * @param fieldIndex The field index (0 = active, 1+ = bench)
     * @returns True if the field index is in the position
     */
    static matchesPosition(position: FieldPosition | undefined, fieldIndex: number): boolean {
        switch (position) {
            case 'active':
                return fieldIndex === 0;
            case 'bench':
                return fieldIndex > 0;
            case undefined:
                return true;
        }
    }

    /**
     * Checks if a single field card matches the given criteria.
     * 
     * @param card The field card to check
     * @param criteria The criteria to match against
     * @param handlerData Handler data for context
     * @param cardRepository Card repository
     * @param fieldIndex The field position (0 = active, 1+ = bench)
     * @returns True if the card matches, false otherwise
     */
    private static matchesCriteria(
        card: FieldCard,
        criteria: FieldTargetCriteria,
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
    ): boolean {
        if (!this.matchesPosition(criteria.position, fieldIndex)) {
            return false;
        }

        // Check field criteria (card properties and field state)
        if (criteria.fieldCriteria) {
            if (!this.evaluateFieldCriteria(
                criteria.fieldCriteria,
                card,
                getFieldInstanceId(card),
                cardRepository,
                handlerData.energy?.attachedEnergyByInstance,
                handlerData.tools?.attachedTools,
                handlerData.statusEffects?.activeStatusEffects[playerId],
                fieldIndex,
            )) {
                return false;
            }
        }

        return true;
    }

    /**
     * Checks whether a single creature matches a FieldTargetCriteria in the context of a passive
     * effect — resolving 'self'/'opponent' relative to the effect's source player.
     *
     * @param criteria The criteria to evaluate
     * @param creature The creature to check
     * @param fieldIndex The creature's field position (0 = active, 1+ = bench)
     * @param creaturePlayerId The player ID that owns the creature
     * @param passiveEffect The effect being matched — used to resolve 'self'/'opponent' via
     *   `sourcePlayer`, and (see below) to bind `isSource` and tool-sourced effects to their creature
     * @param creatureFieldInstanceId The creature's stable field instance id (persists through
     *   evolution) — distinct from `creature.instanceId`, which is only the current evolution
     *   stage's id. Needed to check `passiveEffect.cardInstanceId` correctly for a creature that
     *   evolved after a tool was attached to it, and to look up its attached energy.
     * @param attachedEnergy Energy attached to creatures, keyed by field instance id (for `hasEnergy`)
     * @param cardRepository Card repository for card-attribute lookups
     */
    static matchesContextual(
        criteria: FieldTargetCriteria,
        creature: FieldCard,
        fieldIndex: number,
        creaturePlayerId: number,
        passiveEffect: Pick<PassiveEffect, 'sourcePlayer' | 'toolInstanceId' | 'cardInstanceId'>,
        creatureFieldInstanceId: string,
        attachedEnergy: { [fieldInstanceId: string]: Record<EnergyRequirementType, number> },
        cardRepository: CardRepository,
    ): boolean {
        const effectSourcePlayer = passiveEffect.sourcePlayer;

        if (criteria.player !== undefined) {
            const expectedPlayerId = getRelativePlayer(criteria.player, effectSourcePlayer);
            if (expectedPlayerId !== creaturePlayerId) {
                return false;
            }
        }

        /*
         * Bind the effect to the creature it was registered for. `cardInstanceId` is the stable
         * field instance id of the creature with the ability or holding the tool, captured when
         * the effect was registered — so the effect follows that creature between the active spot
         * and the bench and through evolution, rather than "sticking to a slot" that a different
         * creature then occupies.
         *
         * An ability opts in with `isSource`. A Tool card's own-side criteria always bind to its
         * holder — never a field-wide effect — regardless of what its criteria otherwise say (e.g.
         * a "+20 HP" tool has no explicit instance restriction, but by game rule can never apply
         * to any creature but its holder). This applies uniformly to every modifier type routed
         * through here (hp-bonus, damage-boost, damage-reduction, retreat-cost-modification, ...).
         */
        const boundToSource = criteria.isSource === true
            || (criteria.player === 'self' && passiveEffect.toolInstanceId !== undefined);
        if (boundToSource && (passiveEffect.cardInstanceId === undefined || creatureFieldInstanceId !== passiveEffect.cardInstanceId)) {
            return false;
        }

        if (!this.matchesPosition(criteria.position, fieldIndex)) {
            return false;
        }

        if (criteria.fieldCriteria && !this.evaluateFieldCriteria(
            criteria.fieldCriteria,
            creature,
            creatureFieldInstanceId,
            cardRepository,
            attachedEnergy,
        )) {
            return false;
        }

        return true;
    }

    /**
     * Evaluates a FieldCriteria against a creature, checking both card-level
     * properties (stage, type, attributes) and field-specific state (hasDamage, hasEnergy).
     * Public method for external use in handlers.
     *
     * @param criteria The field criteria to evaluate
     * @param card The creature to check
     * @param fieldInstanceId The creature's stable field instance id, which energy and tools are attached by
     * @param cardRepository Card repository for metadata lookup
     * @param attachedEnergy Optional map of energy by field instance ID
     * @param attachedTools Optional map of tools by field instance ID
     * @returns True if the creature matches the criteria, false otherwise
     */
    static matchesFieldCriteria(
        criteria: FieldCriteria,
        card: FieldCard,
        fieldInstanceId: string,
        cardRepository: CardRepository,
        attachedEnergy?: { [instanceId: string]: Record<EnergyRequirementType, number> },
        attachedTools?: { [instanceId: string]: { templateId: string; instanceId: string }},
        activeStatusEffects?: { type: string }[],
        fieldIndex?: number,
    ): boolean {
        return this.evaluateFieldCriteria(criteria, card, fieldInstanceId, cardRepository, attachedEnergy, attachedTools, activeStatusEffects, fieldIndex);
    }

    /**
     * Evaluates a FieldCriteria against a creature, checking both card-level
     * properties (stage, type, attributes) and field-specific state (hasDamage, hasEnergy).
     * 
     * @param criteria The field criteria to evaluate
     * @param card The creature to check
     * @param fieldInstanceId The creature's stable field instance id, which energy and tools are attached by
     * @param cardRepository Card repository for metadata lookup
     * @param attachedEnergy Optional map of energy by field instance ID
     * @param attachedTools Optional map of tools by field instance ID
     * @returns True if the creature matches the criteria, false otherwise
     */
    private static evaluateFieldCriteria(
        criteria: FieldCriteria,
        card: FieldCard,
        fieldInstanceId: string,
        cardRepository: CardRepository,
        attachedEnergy?: { [instanceId: string]: Record<EnergyRequirementType, number> },
        attachedTools?: { [instanceId: string]: { templateId: string; instanceId: string }},
        activeStatusEffects?: { type: string }[],
        fieldIndex?: number,
    ): boolean {
        // Evaluate card criteria if present - delegate to CardCriteriaFilter
        if (criteria.cardCriteria) {
            if (!CardCriteriaFilter.evaluateCardCriteria(criteria.cardCriteria, card, cardRepository)) {
                return false;
            }
        }

        // Check hasDamage condition
        if (criteria.hasDamage === true && card.damageTaken <= 0) {
            return false;
        }

        // Check hasEnergy condition
        if (criteria.hasEnergy !== undefined) {
            if (!attachedEnergy) {
                return false;
            }

            const creatureEnergy = attachedEnergy[fieldInstanceId];
            if (!creatureEnergy) {
                return false;
            }

            // Get the energy type and required count
            const energyType = Object.keys(criteria.hasEnergy)[0] as EnergyRequirementType;
            const requiredCount = criteria.hasEnergy[energyType] || 1;

            if ((creatureEnergy[energyType] || 0) < requiredCount) {
                return false;
            }
        }

        // Check hasTool condition
        if (criteria.hasTool === true) {
            if (!attachedTools) {
                return false;
            }

            const hasTool = attachedTools[fieldInstanceId] !== undefined;
            if (!hasTool) {
                return false;
            }
        }

        // Check hasStatusCondition
        if (criteria.hasStatusCondition !== undefined && criteria.hasStatusCondition.length > 0) {
            // Status conditions only apply to the active creature (fieldIndex 0)
            if (fieldIndex !== 0) {
                return false;
            }
            if (!activeStatusEffects || activeStatusEffects.length === 0) {
                return false;
            }
            const hasAny = criteria.hasStatusCondition.some(condition => activeStatusEffects.some(effect => effect.type === condition),
            );
            if (!hasAny) {
                return false;
            }
        }

        return true;
    }
}
