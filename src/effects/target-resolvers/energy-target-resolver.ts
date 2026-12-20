import { EnergyTarget, EnergyCriteria, DiscardEnergySource, FieldEnergySource } from '../../repository/targets/energy-target.js';
import { Controllers } from '../../controllers/controllers.js';
import { EffectContext } from '../effect-context.js';
import { EnergyRequirementType } from '../../repository/energy-types.js';
import { EnergyDictionary } from '../../controllers/energy-controller.js';
import { getFieldInstanceId } from '../../utils/field-card-utils.js';
import { HandlerData } from '../../game-handler.js';
import { CardRepository } from '../../repository/card-repository.js';
import { resolveCount } from '../effect-utils.js';
import { getRelativePlayer } from '../../utils/player-target-utils.js';
import { FieldTargetResolver, TargetOption } from './field-target-resolver.js';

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
 * An energy target whose count has been evaluated, so a dynamic count is only evaluated once per resolution.
 */
type CountedEnergyTarget = EnergyTarget & { count: number };

/**
 * Result of energy target resolution.
 */
export type EnergyTargetResolutionResult =
    | ResolvedMultiEnergyTarget
    | { type: 'requires-selection', availableTargets: EnergyOption[], chooser: 'self' | 'opponent' }
    | { type: 'no-valid-targets' };

/**
 * Represents an energy selection option for the player.
 *
 * Two distinct kinds of choice are modeled with this same shape:
 *  - "which source" (location: 'field'): player picks which creature to take energy from;
 *    `availableEnergy` holds every matching type/amount on that creature.
 *    It is not what gets moved: `resolveSelectedOption` narrows it to the option's `count` once picked.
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
     * Resolves an energy target from its source.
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
        const counted: CountedEnergyTarget = { ...target, count };

        if (counted.source.location === 'discard') {
            return this.resolveDiscardEnergyTarget(counted, counted.source, controllers, context);
        }

        return this.resolveFieldEnergyTarget(counted, counted.source, controllers, context);
    }

    /**
     * Resolves an energy target sourced from a player's discard pile, as a single known pool.
     */
    private static resolveDiscardEnergyTarget(
        target: CountedEnergyTarget,
        source: DiscardEnergySource,
        controllers: Controllers,
        context: EffectContext,
    ): EnergyTargetResolutionResult {
        const playerId = getRelativePlayer(source.player, context.sourcePlayer);
        const discarded = controllers.energy.getDiscardedEnergy(playerId);
        const availableEnergy = this.filterEnergyByCriteria(discarded, target.criteria);

        if (this.getTotalEnergy(availableEnergy) === 0) {
            return { type: 'no-valid-targets' };
        }

        const discardOption: EnergyOption = {
            playerId,
            fieldIndex: DISCARD_FIELD_INDEX,
            location: 'discard',
            count: target.count,
            availableEnergy,
            displayName: 'Discard pile',
        };
        return this.resolveSelectedOption(target, discardOption, controllers);
    }

    /**
     * Resolves a known single energy pool (one creature, or the discard pile), choosing between
     * auto-resolving (0 or 1 matching type present, or `count` takes everything) and asking
     * `chooser` which type to take (2+ matching types present).
     */
    private static resolvePoolWithTypeChoice(
        option: EnergyOption,
        count: number,
        chooser: 'self' | 'opponent',
    ): EnergyTargetResolutionResult {
        const availableEnergy = option.availableEnergy;
        const typesPresent = (Object.keys(availableEnergy) as EnergyRequirementType[]).filter(type => (availableEnergy[type] || 0) > 0);

        // No real choice when there's only one matching type, or when `count` takes everything anyway.
        if (typesPresent.length <= 1 || count >= this.getTotalEnergy(availableEnergy)) {
            return this.resolveOptionWithEnergy(option, this.selectEnergy(availableEnergy, count));
        }

        // 2+ matching types: let the chooser pick which type to take (up to `count` of it).
        const typeOptions: EnergyOption[] = typesPresent.map(type => ({
            playerId: option.playerId,
            fieldIndex: option.fieldIndex,
            location: option.location,
            energyType: type,
            count,
            availableEnergy: { [type]: Math.min(availableEnergy[type] || 0, count) },
            displayName: `${option.displayName} (${Math.min(availableEnergy[type] || 0, count)}x ${type})`,
        }));

        return { type: 'requires-selection', availableTargets: typeOptions, chooser };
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
     * Resolves the energy to take from a single known pool: an option the player picked from a
     * `requires-selection` result, or a pool the resolver already knows (one creature, or the
     * discard pile).
     *  - A type-choice option already holds the chosen type capped at its `count`.
     *  - Any other pool is narrowed to the option's `count` according to how the target selects: `fixed`
     *    deterministically, `random` at random, `single-choice` asking its chooser for a type
     *    when the pool holds 2+ matching types.
     *
     * @param target The energy target being resolved
     * @param option The pool to take energy from
     * @param controllers Game controllers
     * @returns Resolution result for the picked option
     */
    static resolveSelectedOption(
        target: EnergyTarget,
        option: EnergyOption,
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        if (option.energyType !== undefined) {
            return this.resolveOptionWithEnergy(option, option.availableEnergy);
        }

        switch (target.type) {
            case 'fixed':
                return this.resolveOptionWithEnergy(option, this.selectEnergy(option.availableEnergy, option.count));
            case 'random':
                return this.resolveOptionWithEnergy(option, this.selectEnergyRandomly(option.availableEnergy, option.count, controllers));
            case 'single-choice':
                return this.resolvePoolWithTypeChoice(option, option.count, target.chooser);
        }
    }

    /**
     * Builds the resolved target taking `energy` from the pool `option` refers to.
     */
    private static resolveOptionWithEnergy(
        option: EnergyOption,
        energy: Partial<Record<EnergyRequirementType, number>>,
    ): ResolvedMultiEnergyTarget {
        return {
            type: 'resolved-multi',
            targets: [{ playerId: option.playerId, fieldIndex: option.fieldIndex, location: option.location, energy }],
        };
    }

    /**
     * Resolves an energy target sourced from creature(s) on the field: first which creature(s)
     * (possibly asking the field target's chooser), then which of their energy.
     */
    private static resolveFieldEnergyTarget(
        target: CountedEnergyTarget,
        source: FieldEnergySource,
        controllers: Controllers,
        context: EffectContext,
    ): EnergyTargetResolutionResult {
        const fieldResolution = FieldTargetResolver.resolveTarget(source.fieldTarget, controllers, context);

        switch (fieldResolution.type) {
            case 'requires-selection':
                return this.resolveCreatureChoice(target, source, fieldResolution.availableTargets, controllers);
            case 'resolved':
                return fieldResolution.targets.length > 0
                    ? this.resolveCreature(target, fieldResolution.targets[0], 'creature', controllers)
                    : { type: 'no-valid-targets' };
            case 'auto-resolved':
                return this.resolveCreature(target, fieldResolution, 'creature', controllers);
            case 'all-matching':
                return this.resolveAcrossCreatures(target, fieldResolution.targets, controllers);
            case 'no-valid-targets':
                return { type: 'no-valid-targets' };
        }
    }

    /**
     * Offers the creatures holding matching energy to the field target's chooser; a lone
     * candidate is picked automatically and resolved the same way as a prompted pick.
     */
    private static resolveCreatureChoice(
        target: CountedEnergyTarget,
        source: FieldEnergySource,
        candidates: TargetOption[],
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        const energyOptions: EnergyOption[] = [];
        for (const candidate of candidates) {
            const availableEnergy = this.getMatchingAttachedEnergy(candidate, target.criteria, controllers);
            if (this.getTotalEnergy(availableEnergy) > 0) {
                energyOptions.push({
                    playerId: candidate.playerId,
                    fieldIndex: candidate.fieldIndex,
                    location: 'field',
                    count: target.count,
                    availableEnergy,
                    displayName: `${candidate.name} (${candidate.position})`,
                });
            }
        }

        if (energyOptions.length === 0) {
            return { type: 'no-valid-targets' };
        }
        if (energyOptions.length === 1) {
            return this.resolveSelectedOption(target, energyOptions[0], controllers);
        }
        if (!('chooser' in source.fieldTarget)) {
            throw new Error(`Field target of type '${source.fieldTarget.type}' unexpectedly requires a selection`);
        }
        return { type: 'requires-selection', availableTargets: energyOptions, chooser: source.fieldTarget.chooser };
    }

    /**
     * Resolves the energy to take from one known creature.
     */
    private static resolveCreature(
        target: CountedEnergyTarget,
        position: { playerId: number; fieldIndex: number },
        displayName: string,
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        const availableEnergy = this.getMatchingAttachedEnergy(position, target.criteria, controllers);
        if (this.getTotalEnergy(availableEnergy) === 0) {
            return { type: 'no-valid-targets' };
        }

        return this.resolveSelectedOption(target, {
            playerId: position.playerId,
            fieldIndex: position.fieldIndex,
            location: 'field',
            count: target.count,
            availableEnergy,
            displayName,
        }, controllers);
    }

    /**
     * Resolves the energy to take across several creatures (e.g. an all-matching field target).
     * Nobody can choose a type across several creatures, so only `fixed` and `random` apply.
     */
    private static resolveAcrossCreatures(
        target: CountedEnergyTarget,
        positions: Array<{ playerId: number; fieldIndex: number }>,
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        switch (target.type) {
            case 'fixed':
                return this.resolveAcrossCreaturesInOrder(positions, target, controllers);
            case 'random':
                return this.resolveAcrossCreaturesRandomly(positions, target, controllers);
            case 'single-choice':
                throw new Error('A single-choice energy target needs a single source; use a single-creature field target or the discard pile');
        }
    }

    /**
     * Takes matching energy from each creature in turn until `count` is reached.
     */
    private static resolveAcrossCreaturesInOrder(
        positions: Array<{ playerId: number; fieldIndex: number }>,
        target: { count: number; criteria?: EnergyCriteria },
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        const results: ResolvedMultiEnergyTarget['targets'] = [];
        let remaining = target.count;

        for (const position of positions) {
            if (remaining <= 0) {
                break;
            }
            const availableEnergy = this.getMatchingAttachedEnergy(position, target.criteria, controllers);
            if (this.getTotalEnergy(availableEnergy) > 0) {
                const selected = this.selectEnergy(availableEnergy, remaining);
                remaining -= this.getTotalEnergy(selected);
                results.push({ playerId: position.playerId, fieldIndex: position.fieldIndex, energy: selected });
            }
        }

        if (results.length === 0) {
            return { type: 'no-valid-targets' };
        }

        return { type: 'resolved-multi', targets: results };
    }

    /**
     * Gets the energy attached to the creature at `position` that matches `criteria`
     * (empty when there's no creature there).
     */
    private static getMatchingAttachedEnergy(
        position: { playerId: number; fieldIndex: number },
        criteria: EnergyCriteria | undefined,
        controllers: Controllers,
    ): Partial<Record<EnergyRequirementType, number>> {
        // Energy is attached to the creature's stable field instance, which persists through evolution
        const fieldInstanceId = controllers.field.getFieldInstanceId(position.playerId, position.fieldIndex);
        if (!fieldInstanceId) {
            return {};
        }
        const attachedEnergy = controllers.energy.getAttachedEnergyByInstance(fieldInstanceId);
        return this.filterEnergyByCriteria(attachedEnergy, criteria);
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
     * Picks `count` energy randomly from the combined pool of every creature's matching energy.
     */
    private static resolveAcrossCreaturesRandomly(
        positions: Array<{ playerId: number; fieldIndex: number }>,
        target: { count: number; criteria?: EnergyCriteria },
        controllers: Controllers,
    ): EnergyTargetResolutionResult {
        // Build flat pool of (playerId, fieldIndex, energyType) entries
        type EnergyCard = { playerId: number; fieldIndex: number; energyType: EnergyRequirementType };
        const pool: EnergyCard[] = [];

        for (const position of positions) {
            const availableEnergy = this.getMatchingAttachedEnergy(position, target.criteria, controllers);
            for (const [ type, qty ] of Object.entries(availableEnergy) as [EnergyRequirementType, number][]) {
                for (let i = 0; i < (qty || 0); i++) {
                    pool.push({ playerId: position.playerId, fieldIndex: position.fieldIndex, energyType: type });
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

        const source = target.source;
        if (source.location === 'discard') {
            const playerId = getRelativePlayer(source.player, context.sourcePlayer);
            const discarded = handlerData.energy?.discardedEnergy?.[playerId];
            if (!discarded) {
                return false;
            }
            const filtered = this.filterEnergyByCriteria(discarded, target.criteria);
            return this.getTotalEnergy(filtered) > 0;
        }

        // Check if field target has any creatures with matching energy
        const fieldTarget = source.fieldTarget;
        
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
