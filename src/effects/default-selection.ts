import { SelectTargetResponseMessage, SelectEnergyResponseMessage, SelectCardResponseMessage, SelectChoiceResponseMessage } from '../messages/response/index.js';
import { PendingSelection, isPendingFieldSelection, isPendingEnergySelection, isPendingCardSelection, isPendingChoiceSelection } from './pending-selection-types.js';

/** How many entries a selection asks for, and whether the same option may be picked more than once */
type SelectionSize = {
    count: number;
    min: number;
    max: number;
    allowRepeats?: boolean;
};

/**
 * Picks the first options that satisfy the size of a selection: `count` of them when possible,
 * otherwise as many as the options allow, as long as that still reaches the minimum.
 * @returns the picked options, or undefined when the options cannot reach the minimum
 */
const pickFirstOptions = <T>(options: readonly T[], { count, min, max, allowRepeats }: SelectionSize): T[] | undefined => {
    const wanted = Math.min(Math.max(count, min), max);
    const size = allowRepeats ? wanted : Math.min(wanted, options.length);
    if (size < min || (size > 0 && options.length === 0)) {
        return undefined;
    }
    return Array.from({ length: size }, (_, index) => options[index % options.length]);
};

/**
 * The default response for an invalid target selection: the first offered targets.
 * @returns undefined if the pending selection is not a field selection or offers too few targets
 */
export const defaultTargetSelection = (pending: PendingSelection): SelectTargetResponseMessage | undefined => {
    if (!isPendingFieldSelection(pending)) {
        return undefined;
    }
    const picked = pickFirstOptions(pending.availableTargets, {
        count: pending.count,
        min: pending.minTargets ?? pending.count,
        max: pending.maxTargets ?? pending.count,
        allowRepeats: pending.allowRepeats,
    });
    return picked && new SelectTargetResponseMessage(picked.map(({ playerId, fieldIndex }) => ({ playerId, fieldIndex })));
};

/**
 * The default response for an invalid energy selection: the first offered energy options.
 * @returns undefined if the pending selection is not an energy selection or offers too few options
 */
export const defaultEnergySelection = (pending: PendingSelection): SelectEnergyResponseMessage | undefined => {
    if (!isPendingEnergySelection(pending)) {
        return undefined;
    }
    const picked = pickFirstOptions(pending.availableEnergy, { count: pending.count, min: pending.count, max: pending.count });
    return picked && new SelectEnergyResponseMessage(picked.map(({ playerId, fieldIndex, energyType }) => (
        energyType === undefined ? { playerId, fieldIndex } : { playerId, fieldIndex, energyType }
    )));
};

/**
 * The default response for an invalid card selection: the first offered cards of the allowed type.
 * @returns undefined if the pending selection is not a card selection or offers too few cards
 */
export const defaultCardSelection = (pending: PendingSelection): SelectCardResponseMessage | undefined => {
    if (!isPendingCardSelection(pending)) {
        return undefined;
    }
    const candidates = pending.availableCards.filter(card => !pending.cardType || card.type === pending.cardType);
    const picked = pickFirstOptions(candidates, { count: pending.count, min: pending.minCount, max: pending.maxCount });
    return picked && new SelectCardResponseMessage(picked.map(card => card.templateId));
};

/**
 * The default response for an invalid choice selection: the first offered choices.
 * @returns undefined if the pending selection is not a choice selection or offers too few choices
 */
export const defaultChoiceSelection = (pending: PendingSelection): SelectChoiceResponseMessage | undefined => {
    if (!isPendingChoiceSelection(pending) || pending.choices.length === 0) {
        return undefined;
    }
    const count = pending.count || 1;
    const picked = pickFirstOptions(pending.choices, { count, min: pending.minCount ?? count, max: pending.maxCount ?? count });
    return picked && new SelectChoiceResponseMessage(picked.map(choice => choice.value));
};
