import { Controllers } from '../controllers/controllers.js';
import { PassiveEffect } from '../controllers/effect-controller.js';
import { EvolutionTimingRule, ModifierEffect, PreventDamageEffect } from '../repository/effect-types.js';
import { EffectValue } from '../repository/effect-value-types.js';
import { FieldTargetCriteria } from '../repository/criteria/field-target-criteria.js';
import { ControllerUtils } from '../utils/controller-utils.js';
import { matchesPlayerTarget } from '../utils/player-target-utils.js';
import { HandlerData } from '../game-handler.js';
import { CardRepository } from '../repository/card-repository.js';
import { GameCard } from '../controllers/card-types.js';
import { EnergyRequirement } from '../repository/card-types.js';
import { EnergyRequirementType } from '../repository/energy-types.js';
import { toFieldCard, getFieldInstanceId } from '../utils/field-card-utils.js';
import { FieldTargetCriteriaFilter } from './filters/field-target-criteria-filter.js';
import { getEffectValueFromView } from './effect-utils.js';
import { PassiveEffectContext } from './effect-context.js';
import { getPassiveEffectsInEffect } from './position-gate.js';

/**
 * Utility class for finding and filtering applicable passive effects.
 * Centralizes the logic for checking if passive effects apply to specific targets.
 */
export class PassiveEffectMatcher {
    /**
     * The passive effects that currently apply, as seen from a handler view.
     *
     * @param handlerData View of the game state
     * @param cardRepository Card repository for looking up abilities
     * @returns The passive effects that apply
     */
    static getPassiveEffects(handlerData: HandlerData, cardRepository: CardRepository): PassiveEffect[] {
        return getPassiveEffectsInEffect(handlerData.effects.activePassiveEffects, handlerData.field.creatures, cardRepository);
    }

    /**
     * The passive effects of a type that currently apply.
     *
     * @param controllers Game controllers
     * @param effectType The type of modifier effect
     * @returns The passive effects of that type that apply
     */
    static getPassiveEffectsByType<T extends ModifierEffect['type']>(
        controllers: Controllers,
        effectType: T,
    ): Array<PassiveEffect & { effect: Extract<ModifierEffect, { type: T }> }> {
        return getPassiveEffectsInEffect(
            controllers.effects.getPassiveEffectsByType(effectType), controllers.field.getAllCreatures(), controllers.cardRepository.cardRepository,
        );
    }

    /**
     * The context a registered passive effect's values (e.g. a damage modifier's amount) are evaluated in,
     * so that 'self'/'opponent' and `isSource` resolve against the effect's owner and creature.
     *
     * @param passiveEffect The registered passive effect
     * @returns The context for evaluating its values
     */
    static getValueContext(passiveEffect: PassiveEffect): PassiveEffectContext {
        return {
            type: 'passive',
            sourcePlayer: passiveEffect.sourcePlayer,
            effectName: passiveEffect.effectName,
            sourceInstanceId: passiveEffect.cardInstanceId,
        };
    }

    /**
     * Check if a retreat-prevention effect applies to the creature at a player's field position.
     *
     * @param effect The passive effect to check
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID to check
     * @param fieldIndex The field position to check (0 = active, 1+ = bench)
     * @returns True if the effect prevents retreat for the specified target
     */
    static isRetreatPreventedFor(
        effect: PassiveEffect,
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
    ): boolean {
        return effect.effect.type === 'retreat-prevention'
            && this.matchesWithEnergy(effect.effect.target, effect, handlerData, cardRepository, playerId, fieldIndex);
    }

    /**
     * Check whether a passive effect's target criteria match the creature at a player's field position,
     * taking the energy attached to it into account.
     *
     * @param criteria The criteria to evaluate
     * @param passiveEffect The effect being matched
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID of the creature
     * @param fieldIndex The field position of the creature (0 = active, 1+ = bench)
     * @returns True if there is a creature at that position and it matches
     */
    private static matchesWithEnergy(
        criteria: FieldTargetCriteria,
        passiveEffect: PassiveEffect,
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
    ): boolean {
        const creature = handlerData.field.creatures[playerId]?.[fieldIndex];
        if (!creature) {
            return false;
        }
        // Field criteria are matched separately so that attached energy is taken into account
        const { fieldCriteria, ...placement } = criteria;
        return FieldTargetCriteriaFilter.matchesContextual(
            placement, toFieldCard(creature), fieldIndex, playerId, passiveEffect, getFieldInstanceId(creature), cardRepository,
        ) && FieldTargetCriteriaFilter.matchesFieldCriteria(
            fieldCriteria || {}, toFieldCard(creature), cardRepository, handlerData.energy.attachedEnergyByInstance,
        );
    }

    /**
     * Check whether a prevent-damage effect protects the defender from this attacker.
     * 
     * @param controllers Game controllers for accessing card repository and field state
     * @param effect The passive effect to check
     * @param attackerPlayerId The player ID of the attacking creature
     * @param attackerFieldIndex The field position of the attacking creature
     * @param defenderPlayerId The player ID of the creature being attacked
     * @param defenderFieldIndex The field position of the creature being attacked
     * @returns True if the effect prevents the damage
     */
    static isDamagePreventedFrom(
        controllers: Controllers,
        effect: PassiveEffect,
        attackerPlayerId: number,
        attackerFieldIndex: number,
        defenderPlayerId: number,
        defenderFieldIndex: number,
    ): boolean {
        // Check if this is a prevent-damage effect
        if (effect.effect.type !== 'prevent-damage') {
            return false;
        }
        
        const prevention = effect.effect as PreventDamageEffect;
        
        const attackerCard = controllers.field.getRawCardByPosition(attackerPlayerId, attackerFieldIndex);
        const defenderCard = controllers.field.getRawCardByPosition(defenderPlayerId, defenderFieldIndex);
        if (!attackerCard || !defenderCard) {
            return false;
        }
        
        if (!FieldTargetCriteriaFilter.matchesContextual(
            prevention.target, defenderCard, defenderFieldIndex, defenderPlayerId, effect,
            controllers.field.getFieldInstanceId(defenderPlayerId, defenderFieldIndex), controllers.cardRepository.cardRepository,
        )) {
            return false;
        }
        
        // Field criteria are matched separately so that attached energy is taken into account
        const { fieldCriteria, ...source } = prevention.damageSource;
        return FieldTargetCriteriaFilter.matchesContextual(
            source, attackerCard, attackerFieldIndex, attackerPlayerId, effect,
            controllers.field.getFieldInstanceId(attackerPlayerId, attackerFieldIndex), controllers.cardRepository.cardRepository,
        ) && FieldTargetCriteriaFilter.matchesFieldCriteria(
            fieldCriteria || {},
            attackerCard,
            controllers.cardRepository.cardRepository,
            ControllerUtils.createPlayerView(controllers, attackerPlayerId).energy?.attachedEnergyByInstance,
        );
    }

    /**
     * Get all retreat-prevention effects that apply to a specific player and field position.
     * 
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID to check
     * @param fieldIndex The field position to check (0 = active, 1+ = bench)
     * @returns Array of applicable retreat-prevention effects
     */
    static getApplicableRetreatPreventions(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
    ): PassiveEffect[] {
        return this.getPassiveEffects(handlerData, cardRepository).filter(effect => this.isRetreatPreventedFor(effect, handlerData, cardRepository, playerId, fieldIndex));
    }

    /**
     * Get all damage-prevention effects protecting the defender from this attacker.
     */
    static getApplicableDamagePreventions(
        controllers: Controllers,
        attackerPlayerId: number,
        attackerFieldIndex: number,
        defenderPlayerId: number,
        defenderFieldIndex: number,
    ): PassiveEffect[] {
        const allEffects = this.getPassiveEffectsByType(controllers, 'prevent-damage');
        return allEffects.filter(effect => this.isDamagePreventedFrom(
            controllers,
            effect,
            attackerPlayerId,
            attackerFieldIndex,
            defenderPlayerId,
            defenderFieldIndex,
        ));
    }

    /**
     * Calculate the effective retreat cost for a creature, considering all retreat cost modifiers.
     * Increases and decreases are summed and floored at 0, then the lowest applicable 'set' replaces the result.
     *
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID of the creature
     * @param fieldIndex The field position of the creature (0 = active, 1+ = bench)
     * @param baseRetreatCost The base retreat cost from the creature card
     * @returns The effective retreat cost after applying all modifiers
     */
    static calculateEffectiveRetreatCost(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
        baseRetreatCost: number,
    ): number {
        let effectiveRetreatCost = baseRetreatCost;
        const setRetreatCosts: number[] = [];

        const creature = handlerData.field.creatures[playerId]?.[fieldIndex];
        if (!creature) {
            return effectiveRetreatCost;
        }
        
        // Apply retreat cost modification effects
        for (const passiveEffect of this.getPassiveEffects(handlerData, cardRepository)) {
            const effect = passiveEffect.effect;

            if (effect.type !== 'retreat-cost-modification' || !FieldTargetCriteriaFilter.matchesContextual(
                effect.target,
                toFieldCard(creature),
                fieldIndex,
                playerId,
                passiveEffect,
                getFieldInstanceId(creature),
                cardRepository,
            )) {
                continue;
            }

            const evaluate = (value: EffectValue) => getEffectValueFromView(value, handlerData, cardRepository, passiveEffect);
            if (effect.operation === 'set') {
                if (effect.condition === undefined || evaluate(effect.condition) !== 0) {
                    setRetreatCosts.push(evaluate(effect.amount));
                }
            } else if (effect.operation === 'decrease') {
                effectiveRetreatCost -= evaluate(effect.amount);
            } else {
                effectiveRetreatCost += evaluate(effect.amount);
            }
        }

        // Retreat cost cannot be negative
        return Math.max(0, setRetreatCosts.length > 0 ? Math.min(...setRetreatCosts) : effectiveRetreatCost);
    }

    /**
     * Check if energy attachment is prevented for a specific creature.
     * 
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID of the creature
     * @param fieldIndex The field position of the creature
     * @returns True if energy attachment is prevented for this creature
     */
    static isEnergyAttachmentPrevented(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
    ): boolean {
        const creature = handlerData.field.creatures[playerId]?.[fieldIndex];
        if (!creature) {
            return false;
        }
        return this.getPassiveEffects(handlerData, cardRepository).some(passiveEffect => passiveEffect.effect.type === 'prevent-energy-attachment'
            && FieldTargetCriteriaFilter.matchesContextual(
                passiveEffect.effect.target,
                toFieldCard(creature),
                fieldIndex,
                playerId,
                passiveEffect,
                getFieldInstanceId(creature),
                cardRepository,
            ));
    }

    /**
     * Check if a creature is exempt from an evolution timing rule by an applicable 'evolution-timing' effect.
     *
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID of the creature
     * @param fieldIndex The field position of the creature
     * @param rule The timing rule to check
     * @returns True if the creature may evolve despite the rule
     */
    static isExemptFromEvolutionTiming(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
        rule: EvolutionTimingRule,
    ): boolean {
        return this.getPassiveEffects(handlerData, cardRepository).some(passiveEffect => passiveEffect.effect.type === 'evolution-timing'
            && passiveEffect.effect.allow.includes(rule)
            && this.matchesWithEnergy(passiveEffect.effect.target, passiveEffect, handlerData, cardRepository, playerId, fieldIndex));
    }

    /**
     * Check if a creature is prevented from attacking.
     * Takes HandlerData so that handlers and the event handler share the same rule.
     *
     * @param handlerData View of the game state
     * @param cardRepository Card repository for criteria matching
     * @param playerId The player ID of the creature
     * @param fieldIndex The field position of the creature
     * @returns True if the creature is prevented from attacking
     */
    static isAttackPrevented(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
    ): boolean {
        const creature = handlerData.field.creatures[playerId]?.[fieldIndex];
        if (!creature) {
            return false;
        }
        return this.getPassiveEffects(handlerData, cardRepository).some(passiveEffect => passiveEffect.effect.type === 'prevent-attack'
            && FieldTargetCriteriaFilter.matchesContextual(
                passiveEffect.effect.target,
                toFieldCard(creature),
                fieldIndex,
                playerId,
                passiveEffect,
                getFieldInstanceId(creature),
                cardRepository,
            ));
    }

    /**
     * Check if a player is prevented from playing a type of card.
     *
     * @param handlerData View of the game state
     * @param cardRepository Card repository for looking up abilities
     * @param playerId The player trying to play the card
     * @param cardType The type of card being played
     * @returns True if an active effect prevents playing that card type
     */
    static isPlayingPrevented(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        cardType: GameCard['type'],
    ): boolean {
        return this.getPassiveEffects(handlerData, cardRepository).some(({ effect, sourcePlayer }) => effect.type === 'prevent-playing'
            && matchesPlayerTarget(playerId, effect.target, sourcePlayer)
            && effect.cardTypes.some(prevented => prevented === cardType));
    }

    static getModifiedAttackEnergyRequirements(
        handlerData: HandlerData,
        cardRepository: CardRepository,
        playerId: number,
        fieldIndex: number,
        baseRequirements: EnergyRequirement[],
    ): EnergyRequirement[] {
        // Collect the total applicable modifier of each energy type
        const totalModifiers = new Map<EnergyRequirementType, number>();

        for (const passiveEffect of this.getPassiveEffects(handlerData, cardRepository)) {
            const effect = passiveEffect.effect;
            if (effect.type !== 'attack-energy-cost-modifier'
                || !this.matchesWithEnergy(effect.target, passiveEffect, handlerData, cardRepository, playerId, fieldIndex)) {
                continue;
            }

            // Extract the modifier amount
            const amount = getEffectValueFromView(effect.amount, handlerData, cardRepository, passiveEffect);
            totalModifiers.set(effect.energyType, (totalModifiers.get(effect.energyType) ?? 0) + amount);
        }
        
        return [ ...totalModifiers ].reduce(
            (requirements, [ energyType, modifier ]) => PassiveEffectMatcher.applyEnergyTypeModifier(requirements, energyType, modifier),
            baseRequirements,
        );
    }

    /**
     * Change the requirements of one energy type by a total amount, applied once across that type's entries.
     * Reductions come off the type's entries in order down to zero; an increase is added to the first entry of the type,
     * or becomes a new entry when the attack has none. 'any' requirements count as colorless, as in payment.
     */
    private static applyEnergyTypeModifier(
        requirements: EnergyRequirement[],
        energyType: EnergyRequirementType,
        modifier: number,
    ): EnergyRequirement[] {
        const isOfType = (req: EnergyRequirement) => req.type === energyType || (energyType === 'colorless' && req.type === 'any');
        if (modifier > 0) {
            const firstIndex = requirements.findIndex(isOfType);
            if (firstIndex === -1) {
                return [ ...requirements, { type: energyType, amount: modifier }];
            }
            return requirements.map((req, index) => index === firstIndex ? { ...req, amount: req.amount + modifier } : req);
        }
        let remainingReduction = -modifier;
        return requirements.map(req => {
            if (!isOfType(req)) {
                return req;
            }
            const reduction = Math.min(req.amount, remainingReduction);
            remainingReduction -= reduction;
            return { ...req, amount: req.amount - reduction };
        });
    }

    /**
     * Check if a status condition is prevented for a specific player's active creature.
     * Queries all active 'status-prevention' passive effects and checks if any matches.
     *
     * @param controllers Game controllers
     * @param playerId The player ID whose active creature is being checked
     * @param fieldIndex The field position to check (0 = active, others are bench)
     * @param condition Optional specific condition to check; if omitted checks for any prevention
     * @returns True if the status condition is prevented for that creature
     */
    static isStatusConditionPrevented(
        controllers: Controllers,
        playerId: number,
        fieldIndex: number,
        condition?: string,
    ): boolean {
        const preventEffects = this.getPassiveEffectsByType(controllers, 'status-prevention');
        if (preventEffects.length === 0) {
            return false;
        }

        const handlerData = ControllerUtils.createPlayerView(controllers, playerId);

        return preventEffects.some(passiveEffect => {
            const eff = passiveEffect.effect;
            if (!this.matchesWithEnergy(eff.target, passiveEffect, handlerData, controllers.cardRepository.cardRepository, playerId, fieldIndex)) {
                return false;
            }
            // Check specific condition if provided
            if (condition && eff.conditions && eff.conditions.length > 0) {
                if (!eff.conditions.includes(condition as Parameters<typeof eff.conditions.includes>[0])) {
                    return false;
                }
            }
            return true;
        });
    }
}
