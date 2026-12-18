import { getChoosingPlayer } from '../chooser-utils.js';
import { Controllers } from '../../controllers/controllers.js';
import { Effect } from '../../repository/effect-types.js';
import { FieldTarget, FixedFieldTarget, FieldTargetCriteria, SingleFieldTarget, ResolvedFieldTarget, ContextualFieldTarget } from '../../repository/targets/field-target.js';
import { CardRepository } from '../../repository/card-repository.js';
import { HandlerData } from '../../game-handler.js';
import { FieldCard } from '../../controllers/field-controller.js';
import { ControllerUtils } from '../../utils/controller-utils.js';
import { toFieldCard } from '../../utils/field-card-utils.js';
import { EffectContext, isTriggerContext } from '../effect-context.js';
import { FieldTargetCriteriaFilter } from '../filters/field-target-criteria-filter.js';

/**
 * Result of target resolution, indicating whether a target was resolved,
 * requires selection, or has no valid targets.
 */
export type TargetResolutionResult =
    | ResolvedFieldTarget // Using the new ResolvedTarget interface
    | { type: 'requires-selection', availableTargets: TargetOption[] }
    | { type: 'no-valid-targets' }
    | { type: 'auto-resolved', playerId: number, fieldIndex: number } // For source-creature targeting cases
    | { type: 'all-matching', targets: { playerId: number, fieldIndex: number }[] }; // For all-matching targets

/**
 * Represents a target option for user selection.
 */
export type TargetOption = {
    playerId: number;
    fieldIndex: number;
    name: string;
    hp: number;
    position: 'active' | 'bench';
};

/**
 * Result of single target resolution, excluding multi-target results.
 */
export type SingleTargetResolutionResult =
    | ResolvedFieldTarget // Using the new ResolvedTarget interface
    | { type: 'requires-selection', availableTargets: TargetOption[] }
    | { type: 'no-valid-targets' }
    | { type: 'auto-resolved', playerId: number, fieldIndex: number };

/**
 * Centralized class for handling all target resolution logic.
 * This eliminates scattered special-case handling and provides a consistent
 * interface for resolving targets across all effect implementations.
 */
export class FieldTargetResolver {
    /**
     * Resolves a target, handling all cases: fixed, choice, and special cases.
     * Returns a resolution result indicating what action to take.
     * 
     * @param target The target to resolve
     * @param controllers Game controllers
     * @param context Effect context
     * @returns A TargetResolutionResult indicating how the target was resolved
     */
    static resolveTarget(
        target: FieldTarget | undefined,
        controllers: Controllers,
        context: EffectContext,
    ): TargetResolutionResult {
        // If no target, can't resolve
        if (!target) {
            return { type: 'no-valid-targets' };
        }

        // Handle contextual targets
        if (target.type === 'contextual') {
            return this.resolveContextualTarget(target, controllers, context);
        }
        
        // Handle all-matching targets
        if (target.type === 'all-matching') {
            const matchingTargets: { playerId: number, fieldIndex: number }[] = [];
            const criteria = target.criteria;
            
            // Determine which players to check based on criteria
            const playerIds: number[] = [];
            if (!criteria.player || criteria.player === 'self') {
                playerIds.push(context.sourcePlayer);
            }
            if (!criteria.player || criteria.player === 'opponent') {
                playerIds.push(1 - context.sourcePlayer);
            }
            
            // Find all matching creature
            for (const playerId of playerIds) {
                // Get all creature (active and benched)
                const handlerData = ControllerUtils.createPlayerView(controllers, context.sourcePlayer);
                const allCreatures = controllers.field.getCards(playerId) || [];
                
                for (let fieldIndex = 0; fieldIndex < allCreatures.length; fieldIndex++) {
                    const creature = allCreatures[fieldIndex];
                    if (creature && FieldTargetResolver.creatureMatchesCriteria(creature, criteria, handlerData, controllers.cardRepository.cardRepository, playerId, fieldIndex, this.getSourceFieldInstanceId(context, handlerData))) {
                        matchingTargets.push({ playerId, fieldIndex });
                    }
                }
            }
            
            if (matchingTargets.length === 0) {
                return { type: 'no-valid-targets' };
            }

            // When random: true, pick `count` times at random (with replacement)
            if (target.random) {
                return this.resolveRandomPickTarget(criteria, target.count, matchingTargets, controllers);
            }
            
            return { type: 'all-matching', targets: matchingTargets };
        }
        
        // Handle fixed targets
        if (target.type === 'fixed') {
            // If playerId and fieldIndex are already set, use them directly
            if ('playerId' in target 
                && typeof target.playerId === 'number' 
                && 'fieldIndex' in target 
                && typeof target.fieldIndex === 'number') {
                return { 
                    type: 'resolved', 
                    targets: [{
                        playerId: target.playerId, 
                        fieldIndex: target.fieldIndex, 
                    }],
                };
            }
            
            // Resolve based on player and position
            const playerId = target.player === 'self' ? context.sourcePlayer : 1 - context.sourcePlayer;
            let fieldIndex: number;
            
            if (target.position === 'active') {
                fieldIndex = 0;
            } else if (target.position === 'source') {
                // For source targeting, determine position based on context type
                if (context.type === 'ability') {
                    fieldIndex = context.fieldPosition;
                } else if (context.type === 'attack') {
                    // Attacks are always from active creature
                    fieldIndex = 0;
                } else if (isTriggerContext(context)) {
                    // For triggers, find the field position of the creature that has the trigger
                    const allCreatures = controllers.field.getCards(playerId);
                    fieldIndex = allCreatures.findIndex((_, index) => controllers.field.getFieldInstanceId(playerId, index) === context.sourceInstanceId);
                    if (fieldIndex === -1) {
                        throw new Error(`Trigger source creature not found: ${context.sourceInstanceId}`);
                    }
                } else {
                    throw new Error(`Source targeting not supported for context type: ${context.type}`);
                }
            } else {
                fieldIndex = 0; // Default to active
            }
            
            return {
                type: 'resolved',
                targets: [{
                    playerId,
                    fieldIndex,
                }],
            };
        }
        
        // For choice targets, check if there are valid targets
        const availableTargets = this.getAvailableTargets(target, controllers, context);
        
        if (availableTargets.length === 0) {
            return { type: 'no-valid-targets' };
        }
        
        /*
         * If there's only one valid target and it's a single-choice target, auto-resolve as resolved
         * But don't auto-resolve for bench damage effects to ensure explicit targeting
         */
        if (availableTargets.length === 1 && target.type === 'single-choice') {
            // Special case for bench damage effects - require explicit selection
            if ('criteria' in target 
                && target.criteria 
                && target.criteria.position === 'bench'
                && context.effectName.includes('damage')) {
                
                // Return requires-selection to force the user to explicitly select the bench creature
                return {
                    type: 'requires-selection',
                    availableTargets,
                };
            }
            
            return {
                type: 'resolved',
                targets: [{
                    playerId: availableTargets[0].playerId,
                    fieldIndex: availableTargets[0].fieldIndex,
                }],
            };
        }

        // For multi-choice targets, auto-resolve when there is exactly one possible combination
        if (target.type === 'multi-choice') {
            if (target.allowRepeats) {
                // With repeats allowed, the only case with no real choice is a single available option:
                // however many units are being placed, they all have to go to that one option.
                if (availableTargets.length === 1) {
                    const only = availableTargets[0];
                    return {
                        type: 'resolved',
                        targets: Array.from({ length: target.count }, () => ({
                            playerId: only.playerId,
                            fieldIndex: only.fieldIndex,
                        })),
                    };
                }
            } else {
                if (availableTargets.length < target.count) {
                    // Not enough distinct options to satisfy the required count without repeats
                    return { type: 'no-valid-targets' };
                }
                // Without repeats, the only case with no real choice is needing exactly as many
                // targets as are available - there's only one way to pick all of them.
                if (availableTargets.length === target.count) {
                    return {
                        type: 'resolved',
                        targets: availableTargets.map(t => ({
                            playerId: t.playerId,
                            fieldIndex: t.fieldIndex,
                        })),
                    };
                }
            }
        }

        // Otherwise, requires selection
        return {
            type: 'requires-selection',
            availableTargets,
        };
    }

    /**
     * Resolves a single target (FixedTarget or SingleChoiceTarget).
     * This method is specifically for effects that expect exactly one target,
     * and will never return an 'all-matching' result.
     * 
     * @param target The single target to resolve
     * @param controllers Game controllers
     * @param context Effect context
     * @returns A SingleTargetResolutionResult indicating how the target was resolved
     */
    static resolveSingleTarget(
        target: SingleFieldTarget | undefined,
        controllers: Controllers,
        context: EffectContext,
    ): SingleTargetResolutionResult {
        // Use the general resolveTarget method but ensure we don't get an 'all-matching' result
        const result = this.resolveTarget(target, controllers, context);
        
        // Filter out 'all-matching' results which shouldn't happen with SingleTarget input
        if (result.type === 'all-matching') {
            // If there are targets, return the first one as a resolved target
            if (result.targets.length > 0) {
                return {
                    type: 'resolved',
                    targets: [{
                        playerId: result.targets[0].playerId,
                        fieldIndex: result.targets[0].fieldIndex,
                    }],
                };
            }
            // If no targets, return no-valid-targets
            return { type: 'no-valid-targets' };
        }
        
        return result;
    }
    
    /**
     * Gets all available target options for user selection.
     * 
     * @param target The target specification
     * @param controllers Game controllers
     * @param context Effect context
     * @returns Array of available target options
     */
    static getAvailableTargets(
        target: FieldTarget,
        controllers: Controllers,
        context: EffectContext,
    ): TargetOption[] {
        const availableTargets: TargetOption[] = [];
        
        // Handle single-choice and multi-choice targets
        if (target.type === 'single-choice' || target.type === 'multi-choice') {
            const chooserId = target.chooser === 'self' ? context.sourcePlayer : 1 - context.sourcePlayer;
            const criteria = target.criteria;
            
            if (criteria.location === 'field') {
                const playerIds = [];
                
                if (!criteria.player || criteria.player === 'self') {
                    playerIds.push(context.sourcePlayer);
                }
                
                if (!criteria.player || criteria.player === 'opponent') {
                    playerIds.push(1 - context.sourcePlayer);
                }
                
                // Create HandlerData view for accessing creature
                const handlerData = ControllerUtils.createPlayerView(controllers, context.sourcePlayer);
                
                for (const playerId of playerIds) {
                    // Get all creature for this player
                    const allCreatures = controllers.field.getCards(playerId) || [];
                    
                    for (let fieldIndex = 0; fieldIndex < allCreatures.length; fieldIndex++) {
                        const creature = allCreatures[fieldIndex];
                        
                        // Skip if no creature at this position
                        if (!creature) {
                            continue;
                        }
                        
                        // Skip active creature if position is explicitly set to 'bench'
                        if (target.criteria?.position === 'bench' && fieldIndex === 0) {
                            continue;
                        }
                        
                        // Skip bench creature if position is explicitly set to 'active'
                        if (target.criteria?.position === 'active' && fieldIndex > 0) {
                            continue;
                        }
                        
                        // Check if creature matches criteria
                        if (FieldTargetResolver.creatureMatchesCriteria(creature, target.criteria, handlerData, controllers.cardRepository.cardRepository, playerId, fieldIndex, this.getSourceFieldInstanceId(context, handlerData))) {
                            const creatureData = controllers.cardRepository.getCreature(creature.templateId);
                            availableTargets.push({
                                playerId,
                                fieldIndex,
                                name: creatureData.name,
                                hp: Math.max(0, controllers.field.getMaxHp(playerId, fieldIndex) - creature.damageTaken),
                                position: fieldIndex === 0 ? 'active' : 'bench',
                            });
                        }
                    }
                }
            }
        }
        
        return availableTargets;
    }

    /**
     * Checks if a target is available for selection.
     * This method is purely about target availability, not effect-specific validation.
     * 
     * @param target The target to check
     * @param handlerData HandlerData view
     * @param context Effect context
     * @returns True if the target is available, false otherwise
     */
    static isTargetAvailable(
        target: FieldTarget | undefined,
        handlerData: HandlerData,
        context: EffectContext,
        cardRepository: CardRepository,
        validationFn?: (creature: FieldCard, handlerData: HandlerData) => boolean,
    ): boolean {
        // Check if the target exists
        if (!target) {
            return false;
        }
        
        // Use validation function if provided to check if any matching creature pass the validation
        if (validationFn) {
            return this.hasValidTargetsWithValidation(target, handlerData, context, cardRepository, validationFn);
        }
        
        // Default behavior: check if target has any matching creature
        return this.hasValidTargets(target, handlerData, context, cardRepository);
    }
    
    /**
     * Check if a target has valid creature that pass the validation function.
     */
    private static hasValidTargetsWithValidation(
        target: FieldTarget,
        handlerData: HandlerData,
        context: EffectContext,
        cardRepository: CardRepository,
        validationFn: (creature: FieldCard, handlerData: HandlerData) => boolean,
    ): boolean {
        // Handle different target types
        if (target.type === 'all-matching' || target.type === 'single-choice') {
            const criteria = target.criteria;
            
            // Determine which players to check based on criteria
            const playerIds = [];
            if (!criteria.player || criteria.player === 'self') {
                playerIds.push(context.sourcePlayer);
            }
            if (!criteria.player || criteria.player === 'opponent') {
                playerIds.push(1 - context.sourcePlayer);
            }
            
            // Check if any creature matches criteria AND passes validation
            for (const playerId of playerIds) {
                const allCreatures = handlerData.field.creatures[playerId] || [];
                
                for (let fieldIndex = 0; fieldIndex < allCreatures.length; fieldIndex++) {
                    const creature = allCreatures[fieldIndex];
                    if (creature 
                        && FieldTargetResolver.creatureMatchesCriteria(toFieldCard(creature), criteria, handlerData, cardRepository, playerId, fieldIndex, this.getSourceFieldInstanceId(context, handlerData))
                        && validationFn(toFieldCard(creature), handlerData)) {
                        return true;
                    }
                }
            }
            
            return false;
        }
        
        // For fixed targets, check the specific creature
        if (target.type === 'fixed') {
            const creature = this.getFixedTargetCreature(target, handlerData, context);
            return creature ? validationFn(creature, handlerData) : false;
        }

        // Contextual targets: check if the context provides the referenced data
        if (target.type === 'contextual') {
            if (context.type === 'attack') {
                return target.reference === 'defender' || target.reference === 'attacker';
            }
            if (isTriggerContext(context)) {
                if (target.reference === 'attacker') {
                    return context.type === 'damaged-trigger'
                        || (context.type === 'before-knockout-trigger' && context.attackerInstanceId !== undefined);
                }
                if (target.reference === 'defender') {
                    return context.type === 'on-attack-trigger';
                }
                if (target.reference === 'trigger-target') {
                    return context.type === 'energy-attachment-trigger';
                }
            }
            return false;
        }

        return true; // Other target types don't need validation
    }

    /**
     * Check if a target has any valid creature (default behavior).
     */
    private static hasValidTargets(
        target: FieldTarget,
        handlerData: HandlerData,
        context: EffectContext,
        cardRepository: CardRepository,
    ): boolean {
        
        // For most targets, just check if there are any matching creature
        if (target.type === 'all-matching' || target.type === 'single-choice') {
            const criteria = target.criteria;
            
            // Determine which players to check based on criteria
            const playerIds = [];
            if (!criteria.player || criteria.player === 'self') {
                playerIds.push(context.sourcePlayer);
            }
            if (!criteria.player || criteria.player === 'opponent') {
                playerIds.push(1 - context.sourcePlayer);
            }
            
            // Check if any creature matches the criteria
            for (const playerId of playerIds) {
                const allCreatures = handlerData.field.creatures[playerId] || [];
                
                for (let fieldIndex = 0; fieldIndex < allCreatures.length; fieldIndex++) {
                    const creature = allCreatures[fieldIndex];
                    if (creature && FieldTargetResolver.creatureMatchesCriteria(toFieldCard(creature), criteria, handlerData, cardRepository, playerId, fieldIndex, this.getSourceFieldInstanceId(context, handlerData))) {
                        return true;
                    }
                }
            }
            
            return false;
        }
        
        // For fixed targets, check if the target creature exists
        if (target.type === 'fixed') {
            const creature = this.getFixedTargetCreature(target, handlerData, context);
            return !!creature;
        }

        // Contextual targets: check if the context provides the referenced data
        if (target.type === 'contextual') {
            if (context.type === 'attack') {
                return target.reference === 'defender' || target.reference === 'attacker';
            }
            if (isTriggerContext(context)) {
                if (target.reference === 'attacker') {
                    return context.type === 'damaged-trigger'
                        || (context.type === 'before-knockout-trigger' && context.attackerInstanceId !== undefined);
                }
                if (target.reference === 'defender') {
                    return context.type === 'on-attack-trigger';
                }
                if (target.reference === 'trigger-target') {
                    return context.type === 'energy-attachment-trigger';
                }
            }
            return false;
        }

        return true;
    }
    
    /**
     * Get the creature for a fixed target.
     */
    private static getFixedTargetCreature(
        target: FixedFieldTarget,
        handlerData: HandlerData,
        context: EffectContext,
    ): FieldCard | undefined {
        // Determine player and position from new target structure
        const playerId = target.player === 'self' ? context.sourcePlayer : (1 - context.sourcePlayer);
        let fieldIndex: number;
        
        if (target.position === 'active') {
            fieldIndex = 0;
        } else if (target.position === 'source') {
            // For source targeting, determine position based on context type
            if (context.type === 'ability') {
                fieldIndex = context.fieldPosition;
            } else if (context.type === 'attack') {
                // Attacks are always from active creature
                fieldIndex = 0;
            } else if (isTriggerContext(context)) {
                // For triggers, find the field position of the creature that has the trigger
                const allCreatures = handlerData.field.creatures[playerId] || [];
                fieldIndex = allCreatures.findIndex(creature => creature?.fieldInstanceId === context.sourceInstanceId);
                if (fieldIndex === -1) {
                    throw new Error(`Trigger source creature not found: ${context.sourceInstanceId}`);
                }
            } else {
                throw new Error(`Source targeting not supported for context type: ${context.type}`);
            }
        } else {
            fieldIndex = 0; // Default to active
        }
        
        const card = handlerData.field?.creatures?.[playerId]?.[fieldIndex];
        return card ? toFieldCard(card) : undefined;
    }
    
    /**
     * Field instance id of the creature an effect comes from, which `isSource` criteria match.
     * Attacks come from the active creature and abilities from their field position; triggered,
     * tool and passive effects carry the instance they were registered for.
     *
     * @param context Effect context
     * @param handlerData HandlerData view
     * @returns The field instance id, or undefined when the effect does not come from a creature
     */
    static getSourceFieldInstanceId(context: EffectContext, handlerData: HandlerData): string | undefined {
        if (context.type === 'attack') {
            return handlerData.field.creatures[context.sourcePlayer][0]?.fieldInstanceId;
        }
        if (context.type === 'ability') {
            return handlerData.field.creatures[context.sourcePlayer][context.fieldPosition]?.fieldInstanceId;
        }
        return context.sourceInstanceId;
    }

    /**
     * Checks if a creature matches the given criteria
     * 
     * @param creature The creature to check
     * @param criteria The criteria to match against
     * @param handlerData HandlerData view
     * @param cardRepository Card repository for card-attribute lookups
     * @param playerId The player ID that owns the creature
     * @param fieldIndex The creature's field position (0 = active, 1+ = bench)
     * @param sourceFieldInstanceId Field instance id of the creature the effect comes from, matched by `isSource`
     * @returns True if the creature matches the criteria, false otherwise
     */
    static creatureMatchesCriteria(
        creature: FieldCard,
        criteria: FieldTargetCriteria,
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
        sourceFieldInstanceId: string | undefined,
    ): boolean {
        if (!criteria) {
            return true;
        }

        // Check position criteria using field index
        if (criteria.position === 'active' && fieldIndex !== 0) {
            return false;
        }

        if (criteria.position === 'bench' && fieldIndex === 0) {
            return false;
        }

        if (criteria.isSource && (sourceFieldInstanceId === undefined
            || handlerData.field.creatures[playerId]?.[fieldIndex]?.fieldInstanceId !== sourceFieldInstanceId)) {
            return false;
        }
        
        // Check field criteria using FieldTargetCriteriaFilter
        if (criteria.fieldCriteria) {
            if (!FieldTargetCriteriaFilter.matchesFieldCriteria(
                criteria.fieldCriteria,
                creature,
                cardRepository,
                handlerData.energy?.attachedEnergyByInstance,
                handlerData.tools?.attachedTools,
                handlerData.statusEffects?.activeStatusEffects[playerId],
                fieldIndex,
            )) {
                return false;
            }
        }
        
        /*
         * Check filter criteria (e.g., 'ultra-beast')
         * TODO: This should use the condition system instead of a filter property
         */
        /*
         *if (criteria.filter === 'ultra-beast') {
         *    try {
         *        const creatureData = cardRepository.getCreature(creature.templateId);
         *        // Ultra beast check should be handled by condition system
         *        // This code path may not be needed if using proper conditions
         *        return false;
         *    } catch (error) {
         *        // If creature not found, criteria doesn't match
         *        return false;
         *    }
         *}
         */
        
        return true;
    }
    
    /**
     * Checks if a target requires selection.
     * This is a replacement for the existing targetRequiresSelection function.
     * 
     * @param target The target to check
     * @param context Effect context
     * @returns True if target selection is needed, false otherwise
     */
    static requiresTargetSelection(
        target: FieldTarget | undefined,
        context: EffectContext,
    ): boolean {
        // If no target, no selection needed
        if (!target) {
            return false; 
        }
        
        // Contextual and fixed targets never require user selection
        if (target.type === 'fixed' || target.type === 'contextual') {
            return false;
        }
        
        // For all choice targets, selection is needed
        return target.type === 'single-choice' || target.type === 'multi-choice';
    }

    /**
     * Resolves a contextual target by looking up the named creature from the execution context.
     * Validates that the execution context matches the expected context type.
     *
     * @param target The contextual target to resolve
     * @param controllers Game controllers
     * @param context Effect context
     * @returns A TargetResolutionResult
     */
    private static resolveContextualTarget(
        target: ContextualFieldTarget<string>,
        controllers: Controllers,
        context: EffectContext,
    ): TargetResolutionResult {
        switch (target.reference) {
            case 'defender': {
                if (context.type === 'attack') {
                    const fieldCards = controllers.field.getCards(context.defenderPlayerId) ?? [];
                    const fieldIndex = fieldCards.findIndex(c => c?.instanceId === context.defenderInstanceId);
                    if (fieldIndex === -1) {
                        return { type: 'no-valid-targets' };
                    }
                    return { type: 'resolved', targets: [{ playerId: context.defenderPlayerId, fieldIndex }] };
                }
                if (context.type === 'on-attack-trigger') {
                    const { defenderInstanceId, defenderPlayerId } = context;
                    const fieldCards = controllers.field.getCards(defenderPlayerId) ?? [];
                    const fieldIndex = fieldCards.findIndex(c => c?.instanceId === defenderInstanceId);
                    if (fieldIndex === -1) {
                        return { type: 'no-valid-targets' };
                    }
                    return { type: 'resolved', targets: [{ playerId: defenderPlayerId, fieldIndex }] };
                }
                throw new Error('Contextual target \'defender\' is only valid in attack or \'on-attack\' trigger context');
            }
            case 'attacker': {
                if (context.type === 'attack') {
                    // Attacker is the source creature
                    const attackerCards = controllers.field.getCards(context.sourcePlayer) ?? [];
                    const fieldIndex = attackerCards.findIndex(c => c?.instanceId === context.attackerInstanceId);
                    if (fieldIndex === -1) {
                        return { type: 'no-valid-targets' }; 
                    }
                    return { type: 'resolved', targets: [{ playerId: context.sourcePlayer, fieldIndex }] };
                }
                if (context.type === 'damaged-trigger' || context.type === 'before-knockout-trigger') {
                    const attackerInstanceId = context.attackerInstanceId;
                    const attackerPlayerId = context.attackerPlayerId;
                    if (!attackerInstanceId || attackerPlayerId === undefined) {
                        return { type: 'no-valid-targets' }; 
                    }
                    const attackerCards = controllers.field.getCards(attackerPlayerId) ?? [];
                    const fieldIndex = attackerCards.findIndex(c => c?.instanceId === attackerInstanceId);
                    if (fieldIndex === -1) {
                        return { type: 'no-valid-targets' }; 
                    }
                    return { type: 'resolved', targets: [{ playerId: attackerPlayerId, fieldIndex }] };
                }
                throw new Error('Contextual target \'attacker\' is only valid in attack or \'damaged\'/\'before-knockout\' trigger context');
            }
            case 'trigger-target': {
                if (context.type !== 'energy-attachment-trigger') {
                    throw new Error('Contextual target \'trigger-target\' is only valid in \'energy-attachment\' trigger context');
                }
                const { triggerTargetInstanceId, triggerTargetPlayerId } = context;
                const targetCards = controllers.field.getCards(triggerTargetPlayerId);
                const fieldIndex = targetCards.findIndex((_, index) => controllers.field.getFieldInstanceId(triggerTargetPlayerId, index) === triggerTargetInstanceId);
                if (fieldIndex === -1) {
                    return { type: 'no-valid-targets' }; 
                }
                return { type: 'resolved', targets: [{ playerId: triggerTargetPlayerId, fieldIndex }] };
            }
            default:
                throw new Error(`Unknown contextual reference: '${target.reference}'`);
        }
    }

    /**
     * Resolves a random-pick target by picking `count` times from `matchingTargets`.
     * The same creature may be picked multiple times; HP effect handlers aggregate damage.
     */
    private static resolveRandomPickTarget(
        criteria: FieldTargetCriteria,
        count: number,
        matchingTargets: Array<{ playerId: number; fieldIndex: number }>,
        controllers: Controllers,
    ): TargetResolutionResult {
        const picks: Array<{ playerId: number; fieldIndex: number }> = [];
        for (let i = 0; i < count; i++) {
            const idx = controllers.random.pickIndex(matchingTargets.length);
            picks.push(matchingTargets[idx]);
        }

        return { type: 'resolved', targets: picks };
    }
    
    /**
     * Handles the common pattern of checking if target selection is needed and setting up pending target selection.
     * This centralizes the logic that was previously duplicated across effect implementations.
     * 
     * @param controllers Game controllers
     * @param effect The effect that may require target selection
     * @param context Effect context
     * @param target Optional explicit target (if not included in the effect)
     * @returns true if pending target selection was set up, false if no selection is needed
     */
    static handleTargetSelection(
        controllers: Controllers,
        effect: Effect,
        context: EffectContext,
        target?: FieldTarget,
    ): boolean {
        // Use the target from the effect if not explicitly provided
        const targetToUse = target || ('target' in effect ? effect.target as FieldTarget : undefined);
        
        // If no target, no selection needed
        if (!targetToUse) {
            return false;
        }
        
        // For single-choice and multi-choice targets, we need to check if there are multiple options
        if (targetToUse.type === 'single-choice' || targetToUse.type === 'multi-choice') {
            // Resolve target using the TargetResolver
            const resolution = this.resolveTarget(targetToUse, controllers, context);
            
            // If target resolution requires selection, set up pending target selection
            if (resolution.type === 'requires-selection') {
                controllers.turnState.setPendingSelection({
                    selectionType: 'field',
                    effect: effect,
                    originalContext: context,
                    continuationEffects: context.selectionContinuationEffects,
                    playerId: getChoosingPlayer(targetToUse.chooser, context),
                    count: targetToUse.type === 'multi-choice' ? targetToUse.count : 1,
                    availableTargets: resolution.availableTargets,
                    allowRepeats: targetToUse.type === 'multi-choice' ? targetToUse.allowRepeats : undefined,
                });
                return true;
            }
            
            // If target is resolved or auto-resolved, no selection needed
            if (resolution.type === 'resolved' || resolution.type === 'auto-resolved') {
                return false;
            }
        }
        
        // For fixed targets, no selection needed
        if (targetToUse.type === 'fixed') {
            return false;
        }
        
        // No target selection needed
        return false;
    }

    /**
     * Validates if a selected target matches the target criteria.
     * 
     * @param target The target definition with criteria
     * @param targetPlayerId The selected target player ID
     * @param targetCreatureIndex The selected target creature index
     * @param controllers Game controllers
     * @param context Effect context
     * @returns true if the target is valid, false otherwise
     */
    static validateTargetSelection(
        target: FieldTarget,
        targetPlayerId: number,
        targetCreatureIndex: number,
        controllers: Controllers,
        context: EffectContext,
    ): boolean {
        if (!target || !('criteria' in target) || !target.criteria) {
            return true; // No criteria means any target is valid
        }

        const handlerData = ControllerUtils.createPlayerView(controllers, context.sourcePlayer);
        const creature = controllers.field.getInstancedCardByPosition(targetPlayerId, targetCreatureIndex);

        if (!creature) {
            return false; // No creature at the specified position
        }

        return this.creatureMatchesCriteria(toFieldCard(creature), target.criteria, handlerData, controllers.cardRepository.cardRepository, targetPlayerId, targetCreatureIndex, this.getSourceFieldInstanceId(context, handlerData));
    }
}
