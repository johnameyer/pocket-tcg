import type { PassiveEffect } from '../controllers/effect-controller.js';
import type { CardRepository } from '../repository/card-repository.js';
import type { InstancedFieldCard, PositionGate } from '../repository/card-types.js';
import { getCurrentTemplateId } from '../utils/field-card-utils.js';
import { FieldTargetCriteriaFilter } from './filters/field-target-criteria-filter.js';

/**
 * Checks whether an ability (or a tool's trigger) works with its creature at a field index.
 *
 * @param gate The ability or tool, with the position its creature has to be in
 * @param fieldIndex The creature's field index (0 = active, 1+ = bench)
 * @returns True if the creature is in the required position, or none is required
 */
export function isInRequiredPosition(gate: PositionGate, fieldIndex: number): boolean {
    return FieldTargetCriteriaFilter.matchesPosition(gate.requiredPosition, fieldIndex);
}

/**
 * The registered passive effects that currently apply — every query of passive effects starts from here.
 *
 * A passive ability applies continuously, so its effects only apply while its creature is in the
 * ability's required position. This is checked against where the creature is now, so the effects
 * follow it as it retreats, is promoted or is switched.
 *
 * @param passiveEffects The registered passive effects
 * @param creatures Each player's field (index 0 = active, 1+ = bench)
 * @param cardRepository Card repository for looking up abilities
 * @returns The passive effects that apply
 */
export function getPassiveEffectsInEffect<T extends PassiveEffect>(
    passiveEffects: T[],
    creatures: InstancedFieldCard[][],
    cardRepository: CardRepository,
): T[] {
    return passiveEffects.filter(passiveEffect => isSourceInRequiredPosition(passiveEffect, creatures, cardRepository));
}

function isSourceInRequiredPosition(
    passiveEffect: PassiveEffect,
    creatures: InstancedFieldCard[][],
    cardRepository: CardRepository,
): boolean {
    // Only a creature's own ability is gated, not a tool attached to it
    if (passiveEffect.cardInstanceId === undefined || passiveEffect.toolInstanceId !== undefined) {
        return true;
    }

    const fieldIndex = creatures[passiveEffect.sourcePlayer].findIndex(creature => creature.fieldInstanceId === passiveEffect.cardInstanceId);
    // Not from a creature on the field, e.g. from a supporter or stadium
    if (fieldIndex < 0) {
        return true;
    }

    const { ability } = cardRepository.getCreature(getCurrentTemplateId(creatures[passiveEffect.sourcePlayer][fieldIndex]));
    /*
     * Effects registered by any other kind of ability (e.g. "during this turn" from a manual ability)
     * were gated when the ability was used or triggered, and then last for their own duration
     */
    return ability?.trigger.type !== 'passive' || isInRequiredPosition(ability, fieldIndex);
}
