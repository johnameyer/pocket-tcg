import { EnergyTarget, EnergyCriteria, DiscardEnergyTarget, FieldEnergyTarget } from '../../repository/targets/energy-target.js';
import { Controllers } from '../../controllers/controllers.js';
import { EffectContext } from '../effect-context.js';
import { EnergyRequirementType } from '../../repository/energy-types.js';
import { EnergyDictionary } from '../../controllers/energy-controller.js';
import { getFieldInstanceId } from '../../utils/field-card-utils.js';
import { HandlerData } from '../../game-handler.js';
import { CardRepository } from '../../repository/card-repository.js';
import { resolveCount } from '../effect-utils.js';
import { FieldTargetResolver } from './field-target-resolver.js';

/**
 * Represents a resolved energy target with specific energy selections from a field card.
 * Kept for use by EnergyTransferEffectHandler which does its own resolution.
 */
export type ResolvedEnergyTarget = {
    type: 'resolved';
    /** Energy location (always 'field' for EnergyTarget) */
    location: 'field';
    /** The creature that has the energy */
    playerId: number;
    fieldIndex: number;
    /** The specific energy amounts to transfer/discard */
    energy: Partial<Record<EnergyRequirementType, number>>;
};

/**
 * Represents energy selections spread across one or more field cards.
 * The resolver always produces this type for EnergyDiscardEffect.
 */
export type ResolvedMultiEnergyTarget = {
    type: 'resolved-multi';
    targets: Array<{
        playerId: number;
        /** -1 sentinel when location is 'discard' (no field creature) */
        fieldIndex: number;
        /** Where this energy came from; defaults to 'field' when absent (existing callers predate discard sourcing) */
        location?: 'field' | 'discard';
        energy: Partial<Record<EnergyRequirementType, number>>;
    }>;
};

/**
 * Result of energy target resolution.
 */
export type EnergyTargetResolutionResult =
    | ResolvedMultiEnergyTarget
    | { type: 'requires-selection', availableTargets: EnergyOption[] }
    | { type: 'no-valid-targets' };

/**
 * Represents an energy selection option for the player.
 *
 * Two distinct kinds of choice are modeled with this same shape:
 *  - "which source" (location: 'field'): player picks which creature to take energy from;
 *    `availableEnergy` holds every matching type/amount on that creature.
 *    It is not what gets moved: `resolveSelectedOption` narrows it to `count` once picked.
 *  - "which type" (energyType set): the source (a single creature, or the discard pile) is
 *    already known, but it holds more than one matching energy type, so the player picks
 *    which type to take; `availableEnergy` holds just that one type capped at the requested count.
 */
export type EnergyOption = {
    /** Field position of the energy */
    playerId: number;
    /** Field position of the energy; -1 sentinel when location is 'discard' (no field creature) */
    fieldIndex: number;
    /** Where this energy is coming from */
    location: 'field' | 'discard';
    /** Available energy that matches criteria */
    availableEnergy: Partial<Record<EnergyRequirementType, number>>;
    /** Display name for the option */
    displayName: string;
    /** How many energy the target takes, evaluated once when the options were built so a prompted pick does not re-evaluate it */
    count: number;
    /** Set when this option represents choosing a specific type from an already-known single source */
    energyType?: EnergyRequirementType;
};

/** Sentinel fieldIndex used for discard-pile-sourced EnergyOptions/resolved targets (no field creature). */
export const DISCARD_FIELD_INDEX = -1;

/**
 * Centralized class for handling energy target resolution.
 * Resolves energy targets from field cards only.
 */
export class EnergyTargetResolver {
    /**
     * Resolves an energy target, handling field-based energy only.
     * 
     * @param target The energy target to resolve
     * @param controllers Game controllers
     * @param context Effect context
     * @returns An EnergyTargetResolutionResult indicating how the energy target was resolved
     */
    static resolveTarget(
        target: EnergyTarget | undefined,
        controllers: Controllers,
        context: EffectContext,
    ): EnergyTargetResolutionResult {
        if (!target) {
            return { type: 'no-valid-targets' };
        }

        const count = resolveCount(target.count, controllers, context);
        if (count === 0) {
            // Taking no energy needs no prompt
            return { type: 'resolved-multi', targets: [] };
        }

        if (target.type === 'discard') {
            return this.resolveDiscardEnergyTarget(target, count, controllers, context);
        }

        return this.resolveFieldEnergyTarget(target, count, controllers, context);
    }

    /**
     * Resolves an energy target sourced from the player's discard pile.
     * If the matching energy spans more than one type, this surfaces a type-choice
     * `requires-selection` result instead of silently auto-picking a type.
     */
    private static resolveDiscardEnergyTarget(
        target: DiscardEnergyTarget,
        count: number,
        controllers: Controllers,
        context: EffectContext,
    ): EnergyTargetResolutionResult {
        const playerId = context.sourcePlayer;
        const discarded = controllers.energy.getDiscardedEnergy(playerId);
        const availableEnergy = this.filterEnergyByCriteria(discarded, target.criteria);

        if (this.getTotalEnergy(availableEnergy) === 0) {
            return { type: 'no-valid-targets' };
        }

        return this.resolvePoolWithTypeChoice(
            playerId,
            DISCARD_FIELD_INDEX,
            'discard',
            'Discard pile',
            availableEnergy,
            count,
        );
    }

    /**
     * Resolves a known single energy pool (one creature, or the discard pile), choosing between
     * auto-resolving (0 or 1 matching type present) and surfacing a type-choice selection
     * (2+ matching types present).
     */
    private static resolvePoolWithTypeChoice(
        playerId: number,
        fieldIndex: number,
        location: 'field' | 'discard',
        displayName: string,
        availableEnergy: Partial<Record<EnergyRequirementType, number>>,
        count: number,
    ): EnergyTargetResolutionResult {
        const typesPresent = (Object.keys(availableEnergy) as EnergyRequirementType[]).filter(type => (availableEnergy[type] || 0) > 0);
        const totalAvailable = this.getTotalEnergy(availableEnergy);

        // No real choice when there's only one matching type, or when `count` takes everything anyway.
        if (typesPresent.length <= 1 || count >= totalAvailable) {
            const selectedEnergy = this.selectEnergy(availableEnergy, count);
            return {
                type: 'resolved-multi',
                targets: [{ playerId, fieldIndex, location, energy: selectedEnergy }],
            };
        }

        // 2+ matching types: let the player choose which type to take (up to `count` of it).
        const typeOptions: EnergyOption[] = typesPresent.map(type => ({
            playerId,
            fieldIndex,
            location,
            energyType: type,
            count,
            availableEnergy: { [type]: Math.min(availableEnergy[type] || 0, count) },
            displayName: `${displayName} (${Math.min(availableEnergy[type] || 0, count)}x ${type})`,
        }));

        return { type: 'requires-selection', availableTargets: typeOptions };
    }

    /**
     * Finds the offered EnergyOption a player's selection refers to. Shared by the
     * select-energy-response validator and the selection resume so both agree on what matches.
     *  - A type-choice option (energyType set) matches only a selection of that same type.
     *  - A source-choice option (no energyType) matches a selection of that creature with no type,
     *    or with a type the creature holds - in which case the option is narrowed to that type.
     *
     * @param availableEnergy The options offered by the pending energy selection
     * @param selection The player's selection
     * @returns The matched option (narrowed to the selected type if one was named), or undefined if none match
     */
    static findSelectedOption(
        availableEnergy: EnergyOption[],
        selection: { playerId: number; fieldIndex: number; energyType?: EnergyRequirementType },
    ): EnergyOption | undefined {
        for (const option of availableEnergy) {
            if (option.playerId !== selection.playerId || option.fieldIndex !== selection.fieldIndex) {
                continue;
            }
            if (option.energyType !== undefined) {
                if (option.energyType === selection.energyType) {
                    return option;
                }
                continue;
            }
            if (selection.energyType === undefined) {
                return option;
            }
            const amount = option.availableEnergy[selection.energyType] || 0;
            if (amount > 0) {
                return { ...option, availableEnergy: { [selection.energyType]: amount }};
            }
        }
        return undefined;
    }

    /**
     * Resolves the energy to take once the player has picked one of the options of a
     * `requires-selection` result.
     *  - A type-choice option already holds the chosen type capped at `count`.
     *  - A source-choice option only fixes which creature to take from; its energy is resolved
     *    exactly as an auto-picked single source would be (honoring the option's `count` and `random`, and
     *    surfacing a type choice when the creature holds 2+ matching types).
     *
     * @param target The energy target the selection was made for
     * @param option The option the player picked
     * @param controllers Game controllers
     * @returns Resolution result for the picked option
     */
    static resolveSelectedOption(
        target: EnergyTarget,
        option: EnergyOption,
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        if (option.energyType !== undefined) {
            return {
                type: 'resolved-multi',
                targets: [{ playerId: option.playerId, fieldIndex: option.fieldIndex, location: option.location, energy: option.availableEnergy }],
            };
        }

        if (target.type === 'field' && target.random) {
            return {
                type: 'resolved-multi',
                targets: [{
                    playerId: option.playerId,
                    fieldIndex: option.fieldIndex,
                    location: option.location,
                    energy: this.selectEnergyRandomly(option.availableEnergy, option.count, controllers),
                }],
            };
        }

        return this.resolvePoolWithTypeChoice(option.playerId, option.fieldIndex, option.location, option.displayName, option.availableEnergy, option.count);
    }

    /**
     * Resolves a field-based energy target.
     * 
     * @param target The field energy target
     * @param controllers Game controllers
     * @param context Effect context
     * @returns Resolution result
     */
    private static resolveFieldEnergyTarget(
        target: FieldEnergyTarget,
        count: number,
        controllers: Controllers,
        context: EffectContext,
    ): EnergyTargetResolutionResult {
        // First, resolve the field target to determine which creature(s)
        const fieldResolution = FieldTargetResolver.resolveTarget(target.fieldTarget, controllers, context);

        if (fieldResolution.type === 'no-valid-targets') {
            return { type: 'no-valid-targets' };
        }

        if (fieldResolution.type === 'requires-selection') {
            // Convert field target options to energy target options
            const energyOptions: EnergyOption[] = [];
            
            for (const option of fieldResolution.availableTargets) {
                // Energy is attached to the creature's stable field instance, which persists through evolution
                const fieldInstanceId = controllers.field.getFieldInstanceId(option.playerId, option.fieldIndex);
                if (!fieldInstanceId) {
                    continue;
                }

                const attachedEnergy = controllers.energy.getAttachedEnergyByInstance(fieldInstanceId);
                const availableEnergy = this.filterEnergyByCriteria(attachedEnergy, target.criteria);

                // Only include if there's available energy matching criteria
                if (this.getTotalEnergy(availableEnergy) > 0) {
                    energyOptions.push({
                        playerId: option.playerId,
                        fieldIndex: option.fieldIndex,
                        location: 'field',
                        count,
                        availableEnergy,
                        displayName: `${option.name} (${option.position})`,
                    });
                }
            }

            if (energyOptions.length === 0) {
                return { type: 'no-valid-targets' };
            }

            // If only one option, auto-pick it - resolved the same way as a prompted pick
            if (energyOptions.length === 1) {
                return this.resolveSelectedOption(target, energyOptions[0], controllers);
            }

            return { type: 'requires-selection', availableTargets: energyOptions };
        }

        // Handle resolved field target
        if (fieldResolution.type === 'resolved' && fieldResolution.targets.length > 0) {
            const fieldTarget = fieldResolution.targets[0];
            const fieldInstanceId = controllers.field.getFieldInstanceId(fieldTarget.playerId, fieldTarget.fieldIndex);
            if (!fieldInstanceId) {
                return { type: 'no-valid-targets' };
            }

            const attachedEnergy = controllers.energy.getAttachedEnergyByInstance(fieldInstanceId);
            const availableEnergy = this.filterEnergyByCriteria(attachedEnergy, target.criteria);

            if (this.getTotalEnergy(availableEnergy) === 0) {
                return { type: 'no-valid-targets' };
            }

            // Random selection bypasses type choice by design (the whole point is non-determinism)
            if (target.random) {
                const selectedEnergy = this.selectEnergyRandomly(availableEnergy, count, controllers);
                return {
                    type: 'resolved-multi',
                    targets: [{
                        playerId: fieldTarget.playerId,
                        fieldIndex: fieldTarget.fieldIndex,
                        location: 'field',
                        energy: selectedEnergy,
                    }],
                };
            }

            return this.resolvePoolWithTypeChoice(fieldTarget.playerId, fieldTarget.fieldIndex, 'field', 'creature', availableEnergy, count);
        }

        // Handle all-matching targets
        if (fieldResolution.type === 'all-matching') {
            if (target.random) {
                return this.resolveAllMatchingRandomly(fieldResolution.targets, { count, criteria: target.criteria }, controllers);
            }
            // Non-random all-matching: collect all matching energy from every creature, up to count total
            const results: Array<{ playerId: number; fieldIndex: number; energy: Partial<Record<EnergyRequirementType, number>> }> = [];
            let remaining = count;

            for (const fieldTarget of fieldResolution.targets) {
                if (remaining <= 0) {
                    break; 
                }
                const fieldInstanceId = controllers.field.getFieldInstanceId(fieldTarget.playerId, fieldTarget.fieldIndex);
                if (!fieldInstanceId) {
                    continue;
                }

                const attachedEnergy = controllers.energy.getAttachedEnergyByInstance(fieldInstanceId);
                const availableEnergy = this.filterEnergyByCriteria(attachedEnergy, target.criteria);

                if (this.getTotalEnergy(availableEnergy) > 0) {
                    const selected = this.selectEnergy(availableEnergy, remaining);
                    remaining -= this.getTotalEnergy(selected);
                    results.push({ playerId: fieldTarget.playerId, fieldIndex: fieldTarget.fieldIndex, energy: selected });
                }
            }

            if (results.length === 0) {
                return { type: 'no-valid-targets' };
            }

            return { type: 'resolved-multi', targets: results };
        }

        return { type: 'no-valid-targets' };
    }

    /**
     * Filters energy dictionary by criteria (energy types).
     * 
     * @param energy The energy dictionary to filter
     * @param criteria Optional criteria to filter by
     * @returns Filtered energy dictionary
     */
    private static filterEnergyByCriteria(
        energy: EnergyDictionary,
        criteria?: EnergyCriteria,
    ): Partial<Record<EnergyRequirementType, number>> {
        if (!criteria || !criteria.energyTypes || criteria.energyTypes.length === 0) {
            // No criteria means all energy types
            return { ...energy };
        }

        const filtered: Partial<Record<EnergyRequirementType, number>> = {};
        for (const type of criteria.energyTypes) {
            if (energy[type] > 0) {
                filtered[type] = energy[type];
            }
        }
        return filtered;
    }

    /**
     * Selects energy from available energy up to the requested count.
     * Distributes evenly across available types.
     * 
     * @param availableEnergy Available energy to select from
     * @param count Maximum count to select
     * @returns Selected energy
     */
    private static selectEnergy(
        availableEnergy: Partial<Record<EnergyRequirementType, number>>,
        count: number,
    ): Partial<Record<EnergyRequirementType, number>> {
        const selected: Partial<Record<EnergyRequirementType, number>> = {};
        let remaining = count;

        // First pass: take at least 1 of each type if available
        const types = Object.keys(availableEnergy) as EnergyRequirementType[];
        for (const type of types) {
            const available = availableEnergy[type] || 0;
            if (available > 0 && remaining > 0) {
                const take = Math.min(1, available, remaining);
                selected[type] = take;
                remaining -= take;
            }
        }

        // Second pass: distribute remaining count across types
        if (remaining > 0) {
            for (const type of types) {
                const available = availableEnergy[type] || 0;
                const alreadySelected = selected[type] || 0;
                const canTake = available - alreadySelected;
                
                if (canTake > 0 && remaining > 0) {
                    const take = Math.min(canTake, remaining);
                    selected[type] = alreadySelected + take;
                    remaining -= take;
                }
            }
        }

        return selected;
    }

    /**
     * Selects energy randomly from available energy up to the requested count.
     * Each individual energy card is equally likely to be selected.
     * 
     * @param availableEnergy Available energy to select from
     * @param count Maximum count to select
     * @param controllers Game controllers for random selection
     * @returns Selected energy
     */
    private static selectEnergyRandomly(
        availableEnergy: Partial<Record<EnergyRequirementType, number>>,
        count: number,
        controllers: Controllers,
    ): Partial<Record<EnergyRequirementType, number>> {
        // Build a flat list of individual energy cards
        const pool: EnergyRequirementType[] = [];
        for (const [ type, qty ] of Object.entries(availableEnergy) as [EnergyRequirementType, number][]) {
            for (let i = 0; i < (qty || 0); i++) {
                pool.push(type);
            }
        }

        const selected: Partial<Record<EnergyRequirementType, number>> = {};
        const remaining = [ ...pool ];
        const picks = Math.min(count, remaining.length);

        for (let i = 0; i < picks; i++) {
            const idx = controllers.random.pickIndex(remaining.length);
            const picked = remaining.splice(idx, 1)[0];
            selected[picked] = (selected[picked] || 0) + 1;
        }

        return selected;
    }

    /**
     * Resolves random energy selection across all matching creatures (all-matching + random).
     * Picks `count` energy randomly from the combined pool of all creatures' energy.
     */
    private static resolveAllMatchingRandomly(
        fieldTargets: Array<{ playerId: number; fieldIndex: number }>,
        target: { count: number; criteria?: EnergyCriteria },
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        // Build flat pool of (playerId, fieldIndex, energyType) entries
        type EnergyCard = { playerId: number; fieldIndex: number; energyType: EnergyRequirementType };
        const pool: EnergyCard[] = [];

        for (const fieldTarget of fieldTargets) {
            const fieldInstanceId = controllers.field.getFieldInstanceId(fieldTarget.playerId, fieldTarget.fieldIndex);
            if (!fieldInstanceId) {
                continue;
            }

            const attachedEnergy = controllers.energy.getAttachedEnergyByInstance(fieldInstanceId);
            const availableEnergy = this.filterEnergyByCriteria(attachedEnergy, target.criteria);

            for (const [ type, qty ] of Object.entries(availableEnergy) as [EnergyRequirementType, number][]) {
                for (let i = 0; i < (qty || 0); i++) {
                    pool.push({ playerId: fieldTarget.playerId, fieldIndex: fieldTarget.fieldIndex, energyType: type });
                }
            }
        }

        if (pool.length === 0) {
            return { type: 'no-valid-targets' };
        }

        // Randomly pick `count` energy from the pool
        const remaining = [ ...pool ];
        const picks = Math.min(target.count, remaining.length);
        const perCreature = new Map<string, { playerId: number; fieldIndex: number; energy: Partial<Record<EnergyRequirementType, number>> }>();

        for (let i = 0; i < picks; i++) {
            const idx = controllers.random.pickIndex(remaining.length);
            const picked = remaining.splice(idx, 1)[0];
            const key = `${picked.playerId}:${picked.fieldIndex}`;
            if (!perCreature.has(key)) {
                perCreature.set(key, { playerId: picked.playerId, fieldIndex: picked.fieldIndex, energy: {}});
            }
            const entry = perCreature.get(key)!;
            entry.energy[picked.energyType] = (entry.energy[picked.energyType] || 0) + 1;
        }

        const targets = Array.from(perCreature.values());
        return { type: 'resolved-multi', targets };
    }

    /**
     * Gets the total number of energy in an energy dictionary.
     * 
     * @param energy Energy dictionary
     * @returns Total energy count
     */
    private static getTotalEnergy(energy: Partial<Record<EnergyRequirementType, number>>): number {
        return Object.values(energy).reduce((sum, count) => sum + (count || 0), 0);
    }

    /**
     * Checks if an energy target is available (has valid targets).
     * 
     * @param target The energy target to check
     * @param handlerData Handler data view
     * @param context Effect context
     * @param cardRepository Card repository
     * @returns True if the target is available, false otherwise
     */
    static isTargetAvailable(
        target: EnergyTarget | undefined,
        handlerData: HandlerData,
        context: EffectContext,
        cardRepository: CardRepository,
    ): boolean {
        if (!target) {
            return false;
        }

        if (target.type === 'discard') {
            const discarded = handlerData.energy?.discardedEnergy?.[context.sourcePlayer];
            if (!discarded) {
                return false;
            }
            const filtered = this.filterEnergyByCriteria(discarded, target.criteria);
            return this.getTotalEnergy(filtered) > 0;
        }

        // Check if field target has any creatures with matching energy
        const fieldTarget = target.fieldTarget;
        
        // Use FieldTargetResolver to check if field target is available
        const isFieldAvailable = FieldTargetResolver.isTargetAvailable(
            fieldTarget,
            handlerData,
            context,
            cardRepository,
            (creature) => {
                // Custom validator: check if creature has energy matching criteria
                const attachedEnergy = handlerData.energy?.attachedEnergyByInstance?.[getFieldInstanceId(creature)];
                
                if (!attachedEnergy) {
                    return false;
                }

                const filtered = this.filterEnergyByCriteria(attachedEnergy, target.criteria);
                return this.getTotalEnergy(filtered) > 0;
            },
        );

        return isFieldAvailable;
    }
}
