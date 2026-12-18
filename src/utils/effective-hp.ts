import type { PassiveEffect } from '../controllers/effect-controller.js';
import type { CardRepository } from '../repository/card-repository.js';
import type { InstancedFieldCard } from '../repository/card-types.js';
import type { EnergyDictionary } from '../controllers/energy-controller.js';
import { FieldTargetCriteriaFilter } from '../effects/filters/field-target-criteria-filter.js';
import { getCurrentTemplateId, toFieldCard } from './field-card-utils.js';

/**
 * A field card's max HP including every hp-bonus passive effect (tools, stadiums, abilities).
 * The single source of truth for damage caps, knockouts and HP display.
 */
export function getEffectiveMaxHp(
    cardRepository: CardRepository,
    passiveEffects: PassiveEffect[],
    attachedEnergy: { [fieldInstanceId: string]: EnergyDictionary },
    card: InstancedFieldCard,
    playerId: number,
    fieldIndex: number,
): number {
    let maxHp = cardRepository.getCreature(getCurrentTemplateId(card)).maxHp;

    for (const passiveEffect of passiveEffects) {
        const { effect } = passiveEffect;
        if (effect.type !== 'hp-bonus' || !FieldTargetCriteriaFilter.matchesContextual(
            effect.target,
            toFieldCard(card),
            fieldIndex,
            playerId,
            passiveEffect,
            card.fieldInstanceId,
            attachedEnergy,
            cardRepository,
        )) {
            continue;
        }

        // HP bonuses are always constants
        if (effect.amount.type === 'constant') {
            maxHp += effect.amount.value;
        }
    }

    return maxHp;
}
