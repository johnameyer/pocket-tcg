import { Controllers } from '../controllers/controllers.js';
import { HandlerData } from '../game-handler.js';
import { ExecutableEffect } from '../repository/effect-types.js';
import { FieldTarget, ResolvedFieldTarget, SingleFieldTarget } from '../repository/targets/field-target.js';
import { ResolvedCardTarget } from '../repository/targets/card-target.js';
import { ResolvedChoiceTarget } from '../repository/targets/choice-target.js';
import { EnergyRequirementType } from '../repository/energy-types.js';
import { ControllerUtils } from '../utils/controller-utils.js';
import { CardRepository } from '../repository/card-repository.js';
import { GameCard } from '../controllers/card-types.js';
import { EffectContext, withOutcome } from './effect-context.js';
import { PendingCardSelection, PendingChoiceSelection, PendingEnergySelection, PendingFieldSelection } from './pending-selection-types.js';
import { ResolutionRequirement, EffectHandler, isEnergyResolutionTarget, isCardResolutionTarget, isChoiceResolutionTarget } from './interfaces/effect-handler-interface.js';
import { effectHandlers } from './handlers/effect-handlers-map.js';
import { FieldTargetResolver, TargetResolutionResult } from './target-resolvers/field-target-resolver.js';
import { EnergyTargetResolver, EnergyOption, ResolvedMultiEnergyTarget } from './target-resolvers/energy-target-resolver.js';
import { CardTargetResolver, PromptedCardTarget } from './target-resolvers/card-target-resolver.js';
import { ChoiceTargetResolver } from './target-resolvers/choice-target-resolver.js';
import { EffectQueueProcessor } from './effect-queue-processor.js';
import { getChoosingPlayer } from './chooser-utils.js';

export class EffectApplier {
    /**
     * Main method for applying effects.
     * This orchestrates the resolution and application of effects.
     * Updated to be HandlerData-primary for validation.
     * 
     * @param effects Array of effects to apply
     * @param controllers Game controllers
     * @param context Effect context
     */
    static applyEffects(effects: ExecutableEffect[], controllers: Controllers, sequenceContext: EffectContext): void {
        // Guard against undefined/null effects
        if (!effects || !Array.isArray(effects)) {
            return;
        }

        // Carries what each applied effect reports on to the effects after it
        let context = sequenceContext;


        // HandlerData view for validation, refreshed once an effect has changed the game
        let handlerData = ControllerUtils.createPlayerView(controllers, context.sourcePlayer);

        for (let effectIndex = 0; effectIndex < effects.length; effectIndex++) {
            const effect = effects[effectIndex];
            // Skip undefined/null effects
            if (!effect || !effect.type) {
                continue;
            }

            // Get the handler for this effect type with proper type safety
            const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;
            
            if (!handler) {
                continue;
            }

            // Validate using HandlerData
            if (!this.canApplyEffect(effect, handlerData, context, controllers.cardRepository.cardRepository)) {
                continue;
            }

            /*
             * If this effect pauses on a player selection (e.g. its target needs a choice), the
             * remaining effects in this list must ride along as continuationEffects so they resume
             * after the selection resolves - otherwise the natural for-loop below never reaches them,
             * since a pause returns out of this function entirely. Harmless to compute unconditionally:
             * it's only ever consumed at the point a pending selection is actually created (see the
             * `context.selectionContinuationEffects` reads across effect-applier.ts/field-target-resolver.ts),
             * so effects that resolve immediately are unaffected - the for-loop just continues as before.
             */
            const continuationEffects = effectIndex < effects.length - 1
                ? effects.slice(effectIndex + 1)
                : undefined;

            // Get resolution requirements from handler
            const requirements = handler.getResolutionRequirements(effect);

            // Handle resolution for all requirements
            const ownContext = this.withoutContinuation(context);
            const effectContext = continuationEffects && continuationEffects.length > 0
                ? { ...ownContext, selectionContinuationEffects: continuationEffects }
                : ownContext;
            const resolvedEffect = this.resolveEffectRequirements(effect, requirements, controllers, effectContext);
            if (!resolvedEffect) {
                if (controllers.turnState.getPendingSelection()) {
                    // The rest of the effects resume once the player has chosen
                    return;
                }
                // Nothing to apply this effect to; the effects after it still happen
                continue;
            }

            // Apply effect directly - handlers are responsible for their own multi-target logic
            context = withOutcome(context, handler.apply(controllers, resolvedEffect, ownContext));
            if (effectIndex < effects.length - 1) {
                // Later effects are validated against the game as this one left it (e.g. a condition it now meets)
                handlerData = ControllerUtils.createPlayerView(controllers, context.sourcePlayer);
            }

            /*
             * Stop processing further effects if a pending selection was set up by the handler.
             * Some effects (e.g. choice-delegation) require player input before subsequent effects
             * can be applied. The state machine's pending selection loop will resume execution
             * after the player responds.
             */
            if (controllers.turnState.getPendingSelection()) {
                this.appendContinuation(controllers, continuationEffects);
                return;
            }
        }
    }
    
    /**
     * Resolves all target requirements for an effect.
     * 
     * @param effect The effect to resolve requirements for
     * @param requirements Array of resolution requirements
     * @param controllers Game controllers
     * @param context Effect context
     * @returns The resolved effect or null if pending selection or no valid targets
     */
    private static resolveEffectRequirements(
        effect: ExecutableEffect,
        requirements: ResolutionRequirement[],
        controllers: Controllers,
        context: EffectContext,
    ): ExecutableEffect | null {
        /*
         * TODO: Replace deep copy hack with proper effect cloning mechanism
         * Deep copy the effect to avoid modifying the original
         */
        const resolvedEffect = JSON.parse(JSON.stringify(effect));

        const result = this.resolveFrom(requirements, resolvedEffect, {}, 0, controllers, context);
        return result ? result.effect : null;
    }

    /**
     * Resolves requirements[startIndex..] in order, mutating an accumulator effect and a
     * `resolved` map (targetProperty -> resolved value) as it goes so that later requirements'
     * `filter` can see earlier ones via `dependsOn`. Shared by the initial resolution pass and
     * by both selection-resume paths (`resumeEffectWithSelection` / `resumeEffectWithCardSelection`)
     * so a chain of selections (e.g. evolution-skip's fieldBase -> handEvolution) can pause and
     * resume mid-way without re-deriving which requirement comes next.
     *
     * Returns null when a pending selection was set up (caller should stop) or when a required
     * target had no valid candidates. Otherwise returns the fully-resolved effect and resolved map.
     */
    private static resolveFrom(
        requirements: ResolutionRequirement[],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- resolvedEffect is a JSON.parse-produced plain object being built up property-by-property, same as the rest of this file
        resolvedEffect: any,
        resolved: Record<string, unknown>,
        startIndex: number,
        controllers: Controllers,
        context: EffectContext,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ): { effect: any; resolved: Record<string, unknown> } | null {
        for (let i = startIndex; i < requirements.length; i++) {
            const requirement = requirements[i];
            const target = requirement.target;
            let resolvedTarget: ResolvedFieldTarget | ResolvedMultiEnergyTarget | ResolvedCardTarget | ResolvedChoiceTarget | undefined;

            /*
             * Check if this is an EnergyTarget (type 'field' or 'discard'), a CardTarget, or a
             * FieldTarget. EnergyTarget's 'field'/'discard' discriminants never collide with the
             * others'; CardTarget vs FieldTarget is distinguished structurally by isCardResolutionTarget.
             */
            if (target && typeof target === 'object' && isEnergyResolutionTarget(target)) {
                // This is an EnergyTarget - use EnergyTargetResolver
                const energyTarget = target;

                /*
                 * Check if selection is needed (EnergyTargetResolver handles inner fieldTarget resolution)
                 * TODO: Implement handleTargetSelection for EnergyTargetResolver if needed
                 */

                const resolution = EnergyTargetResolver.resolveTarget(energyTarget, controllers, context);

                if (resolution.type === 'requires-selection') {
                    // Prompt the player to choose which creature(s) to take energy from
                    const pendingEnergySelection: PendingEnergySelection = {
                        selectionType: 'energy',
                        effect: resolvedEffect,
                        originalContext: context,
                        continuationEffects: context.selectionContinuationEffects,
                        playerId: energyTarget.type === 'field' && 'chooser' in energyTarget.fieldTarget
                            ? getChoosingPlayer(energyTarget.fieldTarget.chooser, context)
                            : context.sourcePlayer,
                        count: 1,
                        availableEnergy: resolution.availableTargets,
                        resolutionIndex: i,
                    };
                    controllers.turnState.setPendingSelection(pendingEnergySelection);
                    return null;
                }

                if (resolution.type === 'no-valid-targets') {
                    if (requirement.required) {
                        return null; // No valid targets for required property
                    }
                    resolvedTarget = undefined;
                } else {
                    // Resolved (always ResolvedMultiEnergyTarget)
                    resolvedTarget = resolution as ResolvedMultiEnergyTarget;
                }
            } else if (target && typeof target === 'object' && isChoiceResolutionTarget(target)) {
                // This is a ChoiceTarget - use ChoiceTargetResolver, honoring filter if present.
                if (target.type === 'resolved') {
                    throw new Error('Encountered an already-resolved ChoiceTarget in resolveFrom - resolveTarget should have returned it directly');
                }
                const result = ChoiceTargetResolver.resolveTarget(target, controllers, context, requirement.filter, resolved);

                if (result.type === 'requires-selection') {
                    const pendingChoiceSelection: PendingChoiceSelection = {
                        selectionType: 'choice',
                        effect: resolvedEffect,
                        originalContext: context,
                        continuationEffects: context.selectionContinuationEffects,
                        playerId: getChoosingPlayer(target.chooser, context),
                        choices: result.availableChoices,
                        count: 1,
                        resolutionIndex: i,
                    };
                    controllers.turnState.setPendingSelection(pendingChoiceSelection);
                    return null;
                }

                if (result.type === 'no-valid-targets') {
                    if (requirement.required) {
                        return null;
                    }
                    resolvedTarget = undefined;
                } else {
                    resolvedTarget = result;
                }
            } else if (target && typeof target === 'object' && isCardResolutionTarget(target)) {
                // This is a CardTarget - use CardTargetResolver, honoring dependsOn/filter if present.
                if (target.type === 'resolved') {
                    throw new Error('Encountered an already-resolved CardTarget in resolveFrom - resolveTarget should have returned it directly');
                }
                const result = CardTargetResolver.resolveTarget(target, controllers, context, requirement.filter, resolved);

                if (result.type === 'requires-selection') {
                    const playerId = getChoosingPlayer(result.target.chooser, context);
                    const { minCount, maxCount } = this.cardSelectionBounds(result.target);
                    const pendingCardSelection: PendingCardSelection = {
                        selectionType: 'card',
                        effect: resolvedEffect,
                        originalContext: context,
                        continuationEffects: context.selectionContinuationEffects,
                        playerId,
                        location: target.location,
                        ownerId: CardTargetResolver.getZoneOwners(target, context.sourcePlayer)[0],
                        count: maxCount,
                        minCount,
                        maxCount,
                        availableCards: result.availableCards,
                        resolutionIndex: i,
                    };
                    controllers.turnState.setPendingSelection(pendingCardSelection);
                    return null;
                }

                if (result.type === 'no-valid-targets') {
                    if (requirement.required) {
                        return null;
                    }
                    resolvedTarget = undefined;
                } else {
                    resolvedTarget = result;
                }
            } else if (requirement.filter) {
                /*
                 * Filtered FieldTarget resolution (evolution-skip's fieldBase): candidates are
                 * narrowed by requirement.filter before deciding auto-resolve vs. selection.
                 * Only single-choice is supported - see the dependsOn/filter TODO on ResolutionRequirement.
                 */
                if (!target || target.type !== 'single-choice') {
                    throw new Error(`Filtered field resolution requirement not supported for target type: ${target?.type}`);
                }
                const filterFn = requirement.filter;
                const options = FieldTargetResolver.getAvailableTargets(target, controllers, context)
                    .filter(option => {
                        const raw = controllers.field.getRawCardByPosition(option.playerId, option.fieldIndex);
                        return !!raw && filterFn(raw, resolved, controllers, context);
                    });

                if (options.length === 0) {
                    if (requirement.required) {
                        return null;
                    }
                    resolvedTarget = undefined;
                } else if (options.length === 1) {
                    resolvedTarget = {
                        type: 'resolved',
                        targets: [{ playerId: options[0].playerId, fieldIndex: options[0].fieldIndex }],
                    };
                } else {
                    const pendingFieldSelection: PendingFieldSelection = {
                        selectionType: 'field',
                        effect: resolvedEffect,
                        originalContext: context,
                        continuationEffects: context.selectionContinuationEffects,
                        playerId: getChoosingPlayer(target.chooser, context),
                        count: 1,
                        availableTargets: options,
                        resolutionIndex: i,
                    };
                    controllers.turnState.setPendingSelection(pendingFieldSelection);
                    return null;
                }
            } else {
                /*
                 * This is a FieldTarget - use FieldTargetResolver, resolving it once so a dynamic count is
                 * only evaluated once. A choice with options left pauses on a player selection that stores
                 * resolvedEffect (not the raw effect) so that any earlier requirement already resolved in
                 * this loop (e.g. a source that auto-resolved before this destination needed a player
                 * choice) isn't discarded.
                 */
                const resolution = FieldTargetResolver.resolveTarget(target, controllers, context);
                if (resolution.type === 'requires-selection') {
                    controllers.turnState.setPendingSelection(this.pendingFieldSelection(resolvedEffect, resolution, context, context.selectionContinuationEffects));
                    return null; // Pending selection
                }

                // Determine if this is a single or multi target
                if (!target) {
                    // No target specified
                    resolvedTarget = undefined;
                } else if (target.type === 'all-matching' || target.type === 'multi-choice') {
                    // Multi-target: convert to array
                    resolvedTarget = this.convertResolutionToResolvedTargets(resolution, context);
                } else {
                    // Single target (fixed, single-choice, contextual or resolved)
                    resolvedTarget = this.convertSingleResolutionToResolvedTarget(resolution, context);
                }

                if (!resolvedTarget && requirement.required) {
                    return null; // No valid targets for required property
                }
            }

            // Set resolved target on the effect using spread operator for type safety
            resolvedEffect = {
                ...resolvedEffect,
                [requirement.targetProperty]: resolvedTarget,
            };
            resolved = {
                ...resolved,
                [requirement.targetProperty]: resolvedTarget,
            };
        }

        return { effect: resolvedEffect, resolved };
    }

    /**
     * How many cards a card choice may pick: exactly one, or between a multi-choice's evaluated bounds.
     */
    private static cardSelectionBounds(target: PromptedCardTarget): { minCount: number; maxCount: number } {
        switch (target.type) {
            case 'single-choice':
                return { minCount: 1, maxCount: 1 };
            case 'multi-choice':
                return { minCount: target.min, maxCount: target.max };
        }
    }

    /**
     * Builds the player prompt for a field target that requires selection, reading the count from the
     * prompted target so it is the number the resolver decided on.
     */
    private static pendingFieldSelection(
        effect: ExecutableEffect,
        resolution: Extract<TargetResolutionResult, { type: 'requires-selection' }>,
        originalContext: EffectContext,
        continuationEffects: ExecutableEffect[] | undefined,
    ): PendingFieldSelection {
        const { target, availableTargets } = resolution;
        return {
            selectionType: 'field',
            effect,
            originalContext,
            continuationEffects,
            playerId: getChoosingPlayer(target.chooser, originalContext),
            count: target.type === 'multi-choice' ? target.count : 1,
            availableTargets,
            allowRepeats: target.type === 'multi-choice' ? target.allowRepeats : undefined,
        };
    }

    /**
     * Converts a single target resolution result to a ResolvedTarget.
     * 
     * @param resolution The single target resolution result
     * @param context The effect context
     * @returns A ResolvedTarget or undefined if no valid target
     */
    private static convertSingleResolutionToResolvedTarget(
        resolution: TargetResolutionResult,
        _context: EffectContext,
    ): ResolvedFieldTarget | undefined {
        switch (resolution.type) {
            case 'resolved':
                return resolution; // Already a ResolvedTarget with targets array
            case 'auto-resolved':
                return {
                    type: 'resolved',
                    targets: [{
                        playerId: resolution.playerId,
                        fieldIndex: resolution.fieldIndex,
                    }],
                };
            
            case 'no-valid-targets':
                // No valid targets found - effect cannot be applied
                return undefined;
                
            case 'requires-selection':
                throw new Error('requires-selection encountered in resolution phase (should have been captured by selection phase)');
                
            default:
                throw new Error(`Unexpected resolution type: ${(resolution as { type?: string }).type ?? resolution}`);
        }
    }
    
    /**
     * Converts a target resolution result to an array of ResolvedTargets.
     * 
     * @param resolution The target resolution result
     * @param context The effect context
     * @returns An array of ResolvedTargets or empty array if no valid targets
     */
    private static convertResolutionToResolvedTargets(
        resolution: TargetResolutionResult,
        _context: EffectContext,
    ): ResolvedFieldTarget {
        switch (resolution.type) {
            case 'resolved':
                return resolution; // Already a ResolvedTarget with targets array
            case 'auto-resolved':
                return {
                    type: 'resolved',
                    targets: [{
                        playerId: resolution.playerId,
                        fieldIndex: resolution.fieldIndex,
                    }],
                };
                
            case 'all-matching':
                return {
                    type: 'resolved',
                    targets: resolution.targets.map(t => ({
                        playerId: t.playerId,
                        fieldIndex: t.fieldIndex,
                    })),
                };
            
            case 'no-valid-targets':
                // No valid targets - return empty resolved target
                return {
                    type: 'resolved',
                    targets: [],
                };
                
            case 'requires-selection':
                // This shouldn't reach here - requires-selection needs handler input
                throw new Error('requires-selection encountered in resolution phase (should have been captured by selection phase)');
                
            default:
                throw new Error(`Unexpected resolution type: ${(resolution as { type?: string }).type ?? resolution}`);
        }
    }
    
    // The resolveTargetToArray method is replaced by convertSingleResolutionToFixedTarget and convertResolutionToFixedTargets

    /**
     * Method to resume effect application after target selection.
     * 
     * @param controllers Game controllers
     * @param pendingSelection The pending target selection
     * @param targetPlayerId The selected target player ID
     * @param targetCreatureIndex The selected target creature index
     */
    static resumeEffectWithSelection(controllers: Controllers, pendingSelection: PendingFieldSelection, selectedTargets: Array<{ playerId: number; fieldIndex: number }>): boolean {
        const { effect, originalContext, selectionType: _selectionType = 'target' } = pendingSelection;
        const context = pendingSelection.continuationEffects && pendingSelection.continuationEffects.length > 0
            ? { ...originalContext, selectionContinuationEffects: pendingSelection.continuationEffects }
            : originalContext;

        /*
         * Target validation is now handled at the event handler level
         * If we reach here, the target is valid
         */

        // Create a resolved target from the selection (may contain multiple targets for multi-choice selections)
        const resolvedTarget = {
            type: 'resolved' as const,
            targets: selectedTargets,
        };

        // Get the handler for this effect type with proper type safety
        const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;
        if (!handler) {
            console.warn(`No handler found for effect type: ${effect.type}`);
            return false;
        }

        // Get resolution requirements from handler
        const requirements = handler.getResolutionRequirements(effect);

        if (pendingSelection.resolutionIndex !== undefined) {
            return this.resumeFromResolutionIndex(controllers, handler, requirements, effect, resolvedTarget, pendingSelection.resolutionIndex, context, originalContext, pendingSelection.continuationEffects);
        }

        /*
         * TODO: Replace deep copy hack with proper effect cloning mechanism
         * Create a deep copy of the effect
         */
        let resolvedEffect = JSON.parse(JSON.stringify(effect));

        // Find the first unresolved requirement that needs selection (in order)
        let targetPropertyUpdated = false;
        
        for (const requirement of requirements) {
            const currentTarget = resolvedEffect[requirement.targetProperty];
            const target = requirement.target;
            
            // Check if this requirement is unresolved and needs selection
            if (target && typeof target === 'object'
                && !isCardResolutionTarget(target)
                && !isChoiceResolutionTarget(target)
                && (target.type === 'single-choice' || target.type === 'multi-choice')
                && (!currentTarget || currentTarget.type !== 'resolved')) {
                // This is the next target that needs selection
                resolvedEffect = {
                    ...resolvedEffect,
                    [requirement.targetProperty]: resolvedTarget,
                };
                targetPropertyUpdated = true;
                break;
            }
        }
        
        // If no property was updated, log a warning
        if (!targetPropertyUpdated) {
            console.warn(`Could not determine which property needs the resolved target for effect type: ${effect.type}`);
            return false;
        }
        
        // Check if there are still unresolved targets that need selection
        for (const requirement of requirements) {
            const currentTarget = resolvedEffect[requirement.targetProperty];
            const target = requirement.target;
            
            // Check if this requirement is still unresolved and needs selection
            if (target && typeof target === 'object'
                && !isCardResolutionTarget(target)
                && !isChoiceResolutionTarget(target)
                && (target.type === 'single-choice' || target.type === 'multi-choice')
                && (!currentTarget || currentTarget.type !== 'resolved')) {
                /*
                 * There's still another target that needs selection.
                 * Compute available targets for the next pending selection so handlers
                 * don't have to re-run resolution themselves.
                 */
                const nextResolution = FieldTargetResolver.resolveTarget(target, controllers, originalContext);
                const nextPendingSelection: PendingFieldSelection = nextResolution.type === 'requires-selection'
                    ? this.pendingFieldSelection(resolvedEffect, nextResolution, originalContext, context.selectionContinuationEffects)
                    : {
                        selectionType: 'field',
                        effect: resolvedEffect,
                        originalContext,
                        continuationEffects: context.selectionContinuationEffects,
                        playerId: getChoosingPlayer(target.chooser, originalContext),
                        count: 1,
                        availableTargets: [],
                    };
                controllers.turnState.setPendingSelection(nextPendingSelection);
                return true; // Indicate that a new pending selection was set up
            }
        }
        
        // All targets are resolved, apply the effect
        return this.applyThenContinue(controllers, handler, resolvedEffect, context, originalContext, pendingSelection.continuationEffects);
    }

    /**
     * Shared resume path for selections created by the generic ResolutionRequirement pipeline
     * (i.e. `pendingSelection.resolutionIndex` is set - see `resolveFrom`). Writes the just-made
     * selection into the requirement at `resolutionIndex` and continues resolving any requirements
     * after it (which may themselves depend on it via `dependsOn`/`filter`, or need their own
     * player selection), applying the handler once everything is resolved.
     */
    private static resumeFromResolutionIndex(
        controllers: Controllers,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- handler is keyed generically across all effect types here
        handler: EffectHandler<any>,
        requirements: ResolutionRequirement[],
        effect: ExecutableEffect,
        resolvedValue: ResolvedFieldTarget | ResolvedCardTarget | ResolvedChoiceTarget,
        resolutionIndex: number,
        context: EffectContext,
        originalContext: EffectContext,
        continuationEffects: ExecutableEffect[] | undefined,
    ): boolean {
        /*
         * TODO: Replace deep copy hack with proper effect cloning mechanism
         * Create a deep copy of the effect
         */
        let resolvedEffect = JSON.parse(JSON.stringify(effect));
        resolvedEffect = {
            ...resolvedEffect,
            [requirements[resolutionIndex].targetProperty]: resolvedValue,
        };

        const resolved: Record<string, unknown> = {};
        for (let j = 0; j <= resolutionIndex; j++) {
            resolved[requirements[j].targetProperty] = resolvedEffect[requirements[j].targetProperty];
        }

        const result = this.resolveFrom(requirements, resolvedEffect, resolved, resolutionIndex + 1, controllers, context);
        if (!result) {
            return true; // A new pending selection was set up inside resolveFrom
        }

        return this.applyThenContinue(controllers, handler, result.effect, context, originalContext, continuationEffects);
    }

    /**
     * The context without the effects waiting on a selection: they belong to the list that is paused,
     * not to anything an effect goes on to run.
     */
    private static withoutContinuation(context: EffectContext): EffectContext {
        const { selectionContinuationEffects: _, ...rest } = context;
        return rest as EffectContext;
    }

    /**
     * Makes effects wait on the pending selection, behind whatever already does. For an effect whose own
     * application paused (e.g. a chosen option that needs a target), the rest of its list comes after.
     */
    private static appendContinuation(controllers: Controllers, effects: ExecutableEffect[] | undefined): void {
        const pendingSelection = controllers.turnState.getPendingSelection();
        if (pendingSelection && effects && effects.length > 0) {
            controllers.turnState.setPendingSelection({
                ...pendingSelection,
                continuationEffects: [ ...(pendingSelection.continuationEffects ?? []), ...effects ],
            });
        }
    }

    /**
     * Applies an effect resolved once a paused selection was made, then the effects after it in the
     * paused sequence - seeing what the effect reported - unless it paused on another selection.
     *
     * @returns Whether a new pending selection was set up
     */
    private static applyThenContinue(
        controllers: Controllers,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- handler is keyed generically across all effect types here
        handler: EffectHandler<any>,
        resolvedEffect: ExecutableEffect,
        context: EffectContext,
        originalContext: EffectContext,
        continuationEffects: ExecutableEffect[] | undefined,
    ): boolean {
        const outcome = handler.apply(controllers, resolvedEffect, this.withoutContinuation(context));

        if (controllers.turnState.getPendingSelection()) {
            this.appendContinuation(controllers, continuationEffects);
            return true;
        }

        if (continuationEffects && continuationEffects.length > 0) {
            controllers.effects.pushPendingEffect(continuationEffects, withOutcome(originalContext, outcome));
            EffectQueueProcessor.processQueue(controllers);
            return !!controllers.turnState.getPendingSelection();
        }

        return false;
    }

    /**
     * Check if an effect can be applied.
     * Updated to be HandlerData-primary for validation.
     * First checks if all required targets are available, then calls the handler's canApply method.
     * 
     * @param effect The effect to check
     * @param handlerData HandlerData view
     * @param context Effect context
     * @returns True if the effect can be applied, false otherwise
     */
    static canApplyEffect(effect: ExecutableEffect, handlerData: HandlerData, context: EffectContext, cardRepository: CardRepository): boolean {
        // Get the handler for this effect type with proper type safety
        const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;
        
        if (!handler) {
            console.warn(`No handler found for effect type: ${effect.type}`);
            return false;
        }
        
        // First, check if all required targets are available
        const requirements = handler.getResolutionRequirements(effect);
        
        // If there are requirements, check if all required targets are available
        if (requirements.length > 0) {
            for (const requirement of requirements) {
                const isAvailable = isEnergyResolutionTarget(requirement.target)
                    ? EnergyTargetResolver.isTargetAvailable(requirement.target, handlerData, context, cardRepository)
                    : isCardResolutionTarget(requirement.target)
                        ? CardTargetResolver.isTargetAvailable(requirement.target, handlerData, context, cardRepository)
                        : isChoiceResolutionTarget(requirement.target)
                            ? ChoiceTargetResolver.isTargetAvailable(requirement.target, handlerData)
                            : FieldTargetResolver.isTargetAvailable(requirement.target, handlerData, context, cardRepository);
                if (requirement.required && !isAvailable) {
                    return false;
                }
            }
        }
        
        // If all required targets are available, then check if the handler has additional validation
        if (handler.canApply) {
            return handler.canApply(handlerData, effect, context, cardRepository);
        }
        
        // If no additional validation is needed, the effect can be applied
        return true;
    }

    /**
     * Check if an effect requires target selection.
     * 
     * @param effect The effect to check
     * @param context Effect context
     * @returns True if the effect requires target selection, false otherwise
     */
    static requiresTargetSelection(effect: ExecutableEffect, context: EffectContext): boolean {
        // Get the handler for this effect type with proper type safety
        const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;
        
        if (!handler) {
            console.warn(`No handler found for effect type: ${effect.type}`);
            return false;
        }
        
        // Get resolution requirements from handler
        const requirements = handler.getResolutionRequirements(effect);
        
        // Check if any target requires selection
        for (const requirement of requirements) {
            if (isCardResolutionTarget(requirement.target)) {
                if (requirement.target.type === 'single-choice' || requirement.target.type === 'multi-choice') {
                    return true;
                }
                continue;
            }
            if (isChoiceResolutionTarget(requirement.target)) {
                if (requirement.target.type === 'single-choice' && requirement.target.choices.length > 1) {
                    return true;
                }
                continue;
            }
            const innerTarget = isEnergyResolutionTarget(requirement.target)
                ? (requirement.target.type === 'field' ? requirement.target.fieldTarget : undefined)
                : requirement.target;
            if (FieldTargetResolver.requiresTargetSelection(innerTarget, context)) {
                return true;
            }
        }
        
        return false;
    }

    /**
     * Resume an effect after a card selection has been made by the player.
     * Dispatches to the appropriate handler's resumeWithCardSelection method.
     * Template IDs are resolved to concrete card instances by consuming the first
     * matching available card for each template ID (handles duplicate cards correctly).
     * 
     * @param controllers Game controllers
     * @param pendingSelection The pending card selection
     * @param selectedCardTemplateIds The template IDs of the cards selected by the player
     */
    static resumeEffectWithCardSelection(
        controllers: Controllers,
        pendingSelection: PendingCardSelection,
        selectedCardTemplateIds: string[],
    ): void {
        const { effect, originalContext, availableCards } = pendingSelection;
        const context = pendingSelection.continuationEffects && pendingSelection.continuationEffects.length > 0
            ? { ...originalContext, selectionContinuationEffects: pendingSelection.continuationEffects }
            : originalContext;
        const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;

        if (!handler) {
            console.warn(`No handler found for effect type: ${effect.type}`);
            return;
        }

        // Resolve each template ID to a concrete card instance, consuming duplicates in order
        const remaining = [ ...availableCards ];
        const selectedCards = selectedCardTemplateIds.map(templateId => {
            const idx = remaining.findIndex(card => card.templateId === templateId);
            if (idx === -1) {
                return undefined;
            }
            return remaining.splice(idx, 1)[0];
        }).filter((card): card is GameCard => card !== undefined);

        // Card selections are only ever set up by the requirement pipeline, so they always know which requirement they resolve
        if (pendingSelection.resolutionIndex === undefined) {
            throw new Error(`Card selection for effect type '${effect.type}' was not set up by the requirement pipeline`);
        }
        const requirements = handler.getResolutionRequirements(effect);
        const resolvedCardTarget: ResolvedCardTarget = {
            type: 'resolved',
            location: pendingSelection.location,
            cards: selectedCards.map(card => ({ instanceId: card.instanceId, playerId: pendingSelection.ownerId })),
        };
        this.resumeFromResolutionIndex(controllers, handler, requirements, effect, resolvedCardTarget, pendingSelection.resolutionIndex, context, originalContext, pendingSelection.continuationEffects);
    }

    /**
     * Resume an effect after a named choice has been made by the player (e.g.
     * choice-delegation). Writes the selected value into the requirement at
     * `pendingSelection.resolutionIndex` and continues resolution via `resumeFromResolutionIndex`,
     * exactly mirroring `resumeEffectWithCardSelection`'s resolutionIndex-based path.
     *
     * @param controllers Game controllers
     * @param pendingSelection The pending choice selection
     * @param selectedValue The value of the choice selected by the player
     */
    static resumeEffectWithChoiceSelection(
        controllers: Controllers,
        pendingSelection: PendingChoiceSelection,
        selectedValue: string,
    ): void {
        const { effect, originalContext } = pendingSelection;
        const context = pendingSelection.continuationEffects && pendingSelection.continuationEffects.length > 0
            ? { ...originalContext, selectionContinuationEffects: pendingSelection.continuationEffects }
            : originalContext;
        const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;

        if (!handler) {
            console.warn(`No handler found for effect type: ${effect.type}`);
            return;
        }

        if (pendingSelection.resolutionIndex === undefined) {
            console.warn(`Handler for effect type '${effect.type}' does not support resolutionIndex-based choice selection resume`);
            return;
        }

        const requirements = handler.getResolutionRequirements(effect);
        const resolvedChoiceTarget: ResolvedChoiceTarget = {
            type: 'resolved',
            value: selectedValue,
        };
        this.resumeFromResolutionIndex(controllers, handler, requirements, effect, resolvedChoiceTarget, pendingSelection.resolutionIndex, context, originalContext, pendingSelection.continuationEffects);
    }

    /**
     * Resume an effect after an energy selection has been made by the player.
     * Resolves the selected EnergyOptions into a ResolvedMultiEnergyTarget and
     * re-runs the effect with the resolved energy.
     * 
     * @param controllers Game controllers
     * @param pendingSelection The pending energy selection
     * @param selectedTargets The creatures selected by the player (playerId + fieldIndex)
     */
    static resumeEffectWithEnergySelection(
        controllers: Controllers,
        pendingSelection: PendingEnergySelection,
        selectedTargets: Array<{ playerId: number; fieldIndex: number; energyType?: EnergyRequirementType }>,
    ): void {
        const { effect, originalContext, availableEnergy } = pendingSelection;
        const context = pendingSelection.continuationEffects && pendingSelection.continuationEffects.length > 0
            ? { ...originalContext, selectionContinuationEffects: pendingSelection.continuationEffects }
            : originalContext;
        const handler = effectHandlers[effect.type] as EffectHandler<typeof effect>;

        if (!handler) {
            console.warn(`No handler found for effect type: ${effect.type}`);
            return;
        }

        // Build ResolvedMultiEnergyTarget from the selected EnergyOptions, matched the same way the
        // select-energy-response validator matched them.
        const resolvedTargets = selectedTargets
            .map(sel => EnergyTargetResolver.findSelectedOption(availableEnergy, sel))
            .filter((opt): opt is EnergyOption => opt !== undefined)
            .map(opt => ({
                playerId: opt.playerId,
                fieldIndex: opt.fieldIndex,
                location: opt.location,
                energy: opt.availableEnergy,
            }));

        const resolvedEnergy: ResolvedMultiEnergyTarget = {
            type: 'resolved-multi',
            targets: resolvedTargets,
        };

        // Find the EnergyTarget property name and replace with resolved value
        const requirements = handler.getResolutionRequirements(effect);
        /*
         * TODO: Replace deep copy hack with proper effect cloning mechanism
         * Deep copy the effect to avoid modifying the original
         */
        let resolvedEffect = JSON.parse(JSON.stringify(effect));
        // Set when another requirement (e.g. the destination field target) also needs player input;
        // resolution is deferred to a follow-up PendingFieldSelection instead of applying immediately.
        let pendingFieldResolution: Extract<TargetResolutionResult, { type: 'requires-selection' }> | undefined;

        for (const requirement of requirements) {
            const target = requirement.target;
            if (target && typeof target === 'object' && ((target as { type?: string }).type === 'field' || (target as { type?: string }).type === 'discard')) {
                resolvedEffect = {
                    ...resolvedEffect,
                    [requirement.targetProperty]: resolvedEnergy,
                };
            } else if (target && typeof target === 'object' && (target as { type?: string }).type === 'fixed') {
                // Resolve fixed field targets before apply() so handler receives 'resolved' type
                const resolution = FieldTargetResolver.resolveSingleTarget(target as SingleFieldTarget, controllers, context);
                if (resolution && resolution.type === 'resolved') {
                    resolvedEffect = {
                        ...resolvedEffect,
                        [requirement.targetProperty]: resolution,
                    };
                }
            } else if (target && typeof target === 'object'
                && ((target as FieldTarget).type === 'single-choice' || (target as FieldTarget).type === 'multi-choice' || (target as FieldTarget).type === 'all-matching')) {
                // Another (destination) target also needs resolving now that the source is known
                const resolution = FieldTargetResolver.resolveTarget(target as FieldTarget, controllers, context);
                if (resolution.type === 'requires-selection') {
                    pendingFieldResolution = resolution;
                } else {
                    resolvedEffect = {
                        ...resolvedEffect,
                        [requirement.targetProperty]: this.convertResolutionToResolvedTargets(resolution, context),
                    };
                }
            }
        }

        if (pendingFieldResolution) {
            controllers.turnState.setPendingSelection(this.pendingFieldSelection(resolvedEffect, pendingFieldResolution, originalContext, pendingSelection.continuationEffects));
            return;
        }

        this.applyThenContinue(controllers, handler, resolvedEffect, context, originalContext, pendingSelection.continuationEffects);
    }
}
