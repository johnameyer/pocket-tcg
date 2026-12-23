import type { PassiveEffect } from '../controllers/effect-controller.js';
import type { CardRepository } from '../repository/card-repository.js';
import type { EnergyDictionary } from '../controllers/energy-controller.js';
import type { InstancedFieldCard, PositionGate } from '../repository/card-types.js';
import { getCurrentTemplateId, toFieldCard } from '../utils/field-card-utils.js';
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
 * What a query of passive effects needs to know about the game: every registered passive effect (the
 * ability-suppression effects among them decide which abilities are active) and the field they apply to.
 */
export type PassiveScope = {
    /** Every registered passive effect, whatever the type being queried */
    registered: PassiveEffect[];
    /** Each player's field (index 0 = active, 1+ = bench) */
    creatures: InstancedFieldCard[][];
    /** Energy attached to creatures, by field instance id */
    attachedEnergy: { [fieldInstanceId: string]: EnergyDictionary };
};

/**
 * The registered passive effects that currently apply — every query of passive effects starts from here.
 *
 * A passive ability applies continuously, so its effects only apply while its creature is in the
 * ability's required position and its ability is not suppressed. Both are checked now, against where
 * the creature is and which suppressors are in effect, so the effects follow it as it retreats, is
 * promoted or is switched, and stop and resume as a suppressor comes and goes.
 *
 * @param passiveEffects The registered passive effects to filter (e.g. only those of one type)
 * @param scope Every registered passive effect and the field
 * @param cardRepository Card repository for looking up abilities
 * @returns The passive effects that apply
 */
export function getPassiveEffectsInEffect<T extends PassiveEffect>(
    passiveEffects: T[],
    scope: PassiveScope,
    cardRepository: CardRepository,
): T[] {
    return passiveEffects.filter(passiveEffect => {
        const source = findAbilitySource(passiveEffect, scope.creatures, cardRepository);
        if (!source) {
            return true;
        }
        if (source.ability.trigger.type !== 'passive') {
            /*
             * Effects registered by any other kind of ability (e.g. "during this turn" from a manual ability)
             * were gated when the ability was used or triggered, and then last for their own duration
             */
            return true;
        }
        // Suppression is never itself suppressed, which is what keeps `isAbilityActive` from depending on itself
        return isInRequiredPosition(source.ability, source.fieldIndex)
            && (passiveEffect.effect.type === 'ability-suppression' || isAbilityActive(scope, cardRepository, passiveEffect.sourcePlayer, source.fieldIndex));
    });
}

/**
 * Checks whether the ability of the creature at a field position is active, i.e. not shut off by an
 * `ability-suppression` effect. This is the single place that decides it: using a manual ability,
 * triggering an ability and applying a passive ability's effects all go through it.
 *
 * The suppressors are the ability-suppression effects that are in effect themselves (their own required
 * position holds, or they come from a Tool, Stadium or one-off effect) — an ability-suppression effect
 * is never switched off by another, so the answer does not depend on the order of the effects and two
 * creatures that suppress each other are both suppressed.
 *
 * Only the creature's own ability is covered: attacks, Tools and Stadiums are not abilities.
 *
 * @param scope Every registered passive effect and the field
 * @param cardRepository Card repository for looking up abilities
 * @param playerId The player whose creature it is
 * @param fieldIndex The creature's field index (0 = active, 1+ = bench)
 * @returns True if there is a creature there and nothing suppresses its ability (whether or not it has one)
 */
export function isAbilityActive(scope: PassiveScope, cardRepository: CardRepository, playerId: number, fieldIndex: number): boolean {
    const creature = scope.creatures[playerId]?.[fieldIndex];
    if (!creature) {
        return false;
    }
    return !scope.registered.some(passiveEffect => passiveEffect.effect.type === 'ability-suppression'
        && isSourceInRequiredPosition(passiveEffect, scope.creatures, cardRepository)
        && FieldTargetCriteriaFilter.matchesContextual(
            passiveEffect.effect.target, toFieldCard(creature), fieldIndex, playerId, passiveEffect, creature.fieldInstanceId, scope.attachedEnergy, cardRepository,
        ));
}

/**
 * The creature and ability a passive effect was registered by, when it was registered by a creature's
 * own ability — not by a tool attached to it, or a supporter or stadium.
 */
function findAbilitySource(passiveEffect: PassiveEffect, creatures: InstancedFieldCard[][], cardRepository: CardRepository) {
    if (passiveEffect.cardInstanceId === undefined || passiveEffect.toolInstanceId !== undefined) {
        return undefined;
    }
    const fieldIndex = creatures[passiveEffect.sourcePlayer].findIndex(creature => creature.fieldInstanceId === passiveEffect.cardInstanceId);
    if (fieldIndex < 0) {
        return undefined;
    }
    const { ability } = cardRepository.getCreature(getCurrentTemplateId(creatures[passiveEffect.sourcePlayer][fieldIndex]));
    return ability ? { fieldIndex, ability } : undefined;
}

/**
 * Whether the creature that registered a passive effect with a passive ability is in the ability's
 * required position (any other effect is always in position).
 */
function isSourceInRequiredPosition(passiveEffect: PassiveEffect, creatures: InstancedFieldCard[][], cardRepository: CardRepository): boolean {
    const source = findAbilitySource(passiveEffect, creatures, cardRepository);
    return source === undefined || source.ability.trigger.type !== 'passive' || isInRequiredPosition(source.ability, source.fieldIndex);
}
