import { GlobalController, GenericControllerProvider } from '@cards-ts/core';
import { Effect, ModifierEffect } from '../repository/effect-types.js';
import { EffectContext } from '../effects/effect-context.js';
import { Duration } from '../repository/duration-types.js';
import type { Controllers } from './controllers.js';

/**
 * Represents a pending effect that needs to be applied.
 * Used for effects that trigger other effects (e.g., damage effects triggering reactions).
 */
export type PendingEffect = {
    effects: Effect[];
    context: EffectContext;
};

/**
 * Represents a passive effect that is active in the game.
 * Passive effects modify values or prevent actions and persist over time
 * based on their duration.
 */
export type PassiveEffect = {
    /**
     * Unique identifier for this passive effect instance.
     * Used for tracking and removal.
     */
    id: string;
    
    /**
     * The player who *owns* this effect — the player from whose perspective
     * `'self'` and `'opponent'` are resolved in the effect's `FieldTargetCriteria`.
     *
     * For creature abilities: the player who has the creature on their field.
     * For tools: the player whose creature the tool is attached to (not necessarily
     *   the player who played the tool card).
     * For supporters/stadiums: the player who played the card.
     *
     * This is intentionally separate from "who played the card" to allow correct
     * targeting even when a card is played on an opponent's side.
     */
    sourcePlayer: number;
    
    /**
     * Display name for the effect (e.g., "Card Name's Ability").
     */
    effectName: string;
    
    /**
     * The actual modifier effect to apply.
     */
    effect: ModifierEffect;
    
    /**
     * How long the effect remains active.
     */
    duration: Duration;
    
    /**
     * The turn number when this effect was created.
     * Used for duration tracking.
     */
    createdTurn: number;
    
    /**
     * For while-in-play effects on cards/abilities: the instance ID of the card.
     * Used to remove the effect when the card leaves the field.
     */
    cardInstanceId?: string;
    
    /**
     * For while-in-play effects on tools: the instance ID of the tool.
     * Used to remove the effect when the tool is detached.
     */
    toolInstanceId?: string;
};

export type EffectState = {
    /**
     * Queue of effects that need to be applied.
     * Effects are pushed when they trigger other effects and popped one by one for processing.
     */
    immediatelyPendingEffects: PendingEffect[];
    
    /**
     * All currently active passive effects.
     * Effects are added when activated and removed when they expire.
     */
    activePassiveEffects: PassiveEffect[];

    /**
     * Delayed effects waiting for a matching phase and turn.
     */
    scheduledDelayedEffects: ScheduledDelayedEffect[];
    
    /**
     * Counter for generating unique effect IDs.
     */
    nextEffectId: number;

    /**
     * How many cards the most recent move-cards effect moved, for effects that act once per card moved.
     */
    lastMovedCount: number;
};

export type ScheduledDelayedEffect = {
    id: string;
    sourcePlayer: number;
    effectName: string;
    effects: Effect[];
    context: EffectContext;
    createdTurn: number;
    dueTurn: number;
    targetPlayer: 'self' | 'opponent';
    phase: 'start-of-turn' | 'end-of-turn';
};

type EffectControllerDependencies = {};

export class EffectControllerProvider implements GenericControllerProvider<EffectState, EffectControllerDependencies, EffectController> {
    controller(state: EffectState, controllers: EffectControllerDependencies): EffectController {
        return new EffectController(state, controllers);
    }
    
    initialState(): EffectState {
        return {
            immediatelyPendingEffects: [],
            activePassiveEffects: [],
            scheduledDelayedEffects: [],
            nextEffectId: 0,
            lastMovedCount: 0,
        };
    }
    
    dependencies() {
        return {} as const;
    }
}

export class EffectController extends GlobalController<EffectState, EffectControllerDependencies> {
    validate() {
        return true;
    }

    /** Records how many cards a move-cards effect just moved */
    setLastMovedCount(count: number): void {
        this.state.lastMovedCount = count;
    }

    /** How many cards the most recent move-cards effect moved */
    getLastMovedCount(): number {
        return this.state.lastMovedCount;
    }

    /**
     * Push a pending effect to the queue.
     * Should be called when an effect triggers another effect.
     * 
     * @param effects Array of effects to apply
     * @param context Context for the effects
     */
    public pushPendingEffect(effects: Effect[], context: EffectContext): void {
        this.state.immediatelyPendingEffects.push({ effects, context });
    }

    /**
     * Schedule an effect to be applied on a future turn phase.
     *
     * @param sourcePlayer The player who scheduled the effect
     * @param effectName Display name for the effect
     * @param effects Array of effects to apply later
     * @param context Context for the effects
     * @param delayTurns Number of turns to wait before the effect can trigger
     * @param targetPlayer Which player relative to the source player should receive the delayed trigger
     * @param phase The future turn phase that should fire the effect
     * @param createdTurn The turn number when the effect was created
     * @returns The ID of the newly scheduled effect
     */
    public scheduleDelayedEffect(
        sourcePlayer: number,
        effectName: string,
        effects: Effect[],
        context: EffectContext,
        delayTurns: number,
        targetPlayer: 'self' | 'opponent',
        phase: 'start-of-turn' | 'end-of-turn',
        createdTurn: number,
    ): string {
        const id = `delayed-effect-${this.state.nextEffectId++}`;

        this.state.scheduledDelayedEffects.push({
            id,
            sourcePlayer,
            effectName,
            effects,
            context,
            createdTurn,
            dueTurn: createdTurn + delayTurns,
            targetPlayer,
            phase,
        });

        return id;
    }

    /**
     * Pop the next pending effect from the queue.
     * Returns undefined if the queue is empty.
     * 
     * @returns The next pending effect or undefined
     */
    public popPendingEffect(): PendingEffect | undefined {
        return this.state.immediatelyPendingEffects.shift();
    }

    /**
     * Check if there are any pending effects in the queue.
     * 
     * @returns True if there are pending effects, false otherwise
     */
    public hasPendingEffects(): boolean {
        return this.state.immediatelyPendingEffects.length > 0;
    }

    /**
     * Apply all future effects that are due for the current player and phase.
     *
     * @param controllers The game controllers
     * @param phase The current turn phase being processed
     */
    public processDueDelayedEffects(
        controllers: Controllers,
        phase: 'start-of-turn' | 'end-of-turn',
    ): void {
        const currentTurn = controllers.turnCounter.getTurnNumber();
        const currentPlayer = controllers.turn.get();
        const readyEffects = this.state.scheduledDelayedEffects.filter(effect => {
            const targetPlayer = effect.targetPlayer === 'self'
                ? effect.sourcePlayer
                : (effect.sourcePlayer + 1) % controllers.players.count;

            return effect.phase === phase
                && effect.dueTurn <= currentTurn
                && targetPlayer === currentPlayer;
        });

        if (readyEffects.length === 0) {
            return;
        }

        this.state.scheduledDelayedEffects = this.state.scheduledDelayedEffects.filter(effect => {
            return !readyEffects.some(ready => ready.id === effect.id);
        });

        for (const effect of readyEffects) {
            this.pushPendingEffect(effect.effects, effect.context);
        }
    }

    /**
     * Clear all pending effects from the queue.
     * Useful for cleanup or error recovery.
     */
    public clearPendingEffects(): void {
        this.state.immediatelyPendingEffects = [];
    }

    /**
     * Register a new passive effect.
     * The effect becomes active immediately and will be queried when needed.
     * 
     * @param sourcePlayer The player who activated the effect
     * @param effectName Display name for the effect
     * @param effect The modifier effect to apply
     * @param duration How long the effect remains active
     * @param createdTurn The turn number when the effect was created
     * @param cardInstanceId Optional: ID of the card this effect is tied to (for removal tracking)
     * @param toolInstanceId Optional: ID of the tool this effect is tied to (for removal tracking)
     * @returns The ID of the newly registered effect
     */
    public registerPassiveEffect(
        sourcePlayer: number,
        effectName: string,
        effect: ModifierEffect,
        duration: Duration,
        createdTurn: number,
        cardInstanceId?: string,
        toolInstanceId?: string,
    ): string {
        const id = `passive-effect-${this.state.nextEffectId++}`;
        
        const passiveEffect: PassiveEffect = {
            id,
            sourcePlayer,
            effectName,
            effect,
            duration,
            createdTurn,
            cardInstanceId,
            toolInstanceId,
        };
        
        this.state.activePassiveEffects.push(passiveEffect);
        
        return id;
    }

    /**
     * Get all active passive effects of a specific type.
     * 
     * @param effectType The type of effect to retrieve
     * @returns Array of matching passive effects
     */
    public getPassiveEffectsByType<T extends ModifierEffect['type']>(
        effectType: T,
    ): Array<PassiveEffect & { effect: Extract<ModifierEffect, { type: T }> }> {
        const result = this.state.activePassiveEffects.filter(
            (pe): pe is PassiveEffect & { effect: Extract<ModifierEffect, { type: T }> } => pe.effect.type === effectType,
        );
        return result;
    }

    /**
     * Get all active passive effects.
     * 
     * @returns Array of all passive effects
     */
    public getAllPassiveEffects(): PassiveEffect[] {
        return [ ...this.state.activePassiveEffects ];
    }

    /**
     * Remove a specific passive effect by its ID.
     * 
     * @param id The ID of the effect to remove
     */
    public removePassiveEffect(id: string): void {
        this.state.activePassiveEffects = this.state.activePassiveEffects.filter(pe => pe.id !== id);
    }

    /**
     * Remove all passive effects that expire at the end of turn.
     * Should be called at the start of a new turn.
     */
    public clearEndOfTurnEffects(): void {
        this.state.activePassiveEffects = this.state.activePassiveEffects.filter(
            pe => pe.duration.type !== 'until-end-of-turn',
        );
    }

    /**
     * Remove all passive effects that expire at the end of next turn.
     * Should be called at the start of a turn after the turn they were created + 1.
     * 
     * @param currentTurn The current turn number
     */
    public clearEndOfNextTurnEffects(currentTurn: number): void {
        this.state.activePassiveEffects = this.state.activePassiveEffects.filter(
            pe => {
                if (pe.duration.type === 'until-end-of-next-turn') {
                    // Effect should expire if we're at turn createdTurn + 2 or later
                    return currentTurn <= pe.createdTurn + 1;
                }
                return true;
            },
        );
    }

    /**
     * Remove all passive effects associated with a specific card instance.
     * Should be called when a card is knocked out or leaves play.
     * 
     * @param instanceId The instance ID of the card
     */
    public clearEffectsForInstance(instanceId: string): void {
        this.state.activePassiveEffects = this.state.activePassiveEffects.filter(
            pe => {
                // Remove effects tied to this card instance
                if (pe.cardInstanceId === instanceId) {
                    return false;
                }
                // Remove effects tied to tools on this card
                if (pe.toolInstanceId === instanceId) {
                    return false;
                }
                return true;
            },
        );
    }

    /**
     * Remove the effects of a card's own ability, keeping those of any tool attached to it.
     * Should be called when the card evolves.
     * 
     * @param instanceId The field instance ID of the card
     */
    public clearAbilityEffectsForInstance(instanceId: string): void {
        this.state.activePassiveEffects = this.state.activePassiveEffects.filter(
            pe => pe.cardInstanceId !== instanceId || pe.toolInstanceId !== undefined,
        );
    }

    /**
     * Remove all passive effects associated with a specific tool attachment.
     * Should be called when a tool is detached.
     * 
     * @param toolInstanceId The instance ID of the tool
     * @param cardInstanceId The instance ID of the card it was attached to
     */
    public clearEffectsForTool(toolInstanceId: string, cardInstanceId: string): void {
        this.state.activePassiveEffects = this.state.activePassiveEffects.filter(
            pe => {
                // Remove effects tied to this tool on this card
                if (pe.toolInstanceId === toolInstanceId && pe.cardInstanceId === cardInstanceId) {
                    return false;
                }
                return true;
            },
        );
    }

    /**
     * Clear all passive effects.
     * Useful for cleanup or testing.
     */
    public clearAllPassiveEffects(): void {
        this.state.activePassiveEffects = [];
    }
}
