import { Controllers } from '../controllers/controllers.js';
import { PassiveEffect } from '../controllers/effect-controller.js';
import { PreventDamageEffect } from '../repository/effect-types.js';
import { ControllerUtils } from '../utils/controller-utils.js';
import { getRelativePlayer, matchesPlayerTarget } from '../utils/player-target-utils.js';
import { HandlerData } from '../game-handler.js';
import { CardRepository } from '../repository/card-repository.js';
import { GameCard } from '../controllers/card-types.js';
import { EnergyRequirement } from '../repository/card-types.js';
import { EnergyRequirementType } from '../repository/energy-types.js';
import { toFieldCard, getFieldInstanceId } from '../utils/field-card-utils.js';
import { FieldTargetCriteriaFilter } from './filters/field-target-criteria-filter.js';
import { getEffectValueFromView } from './effect-utils.js';

/**
 * Utility class for finding and filtering applicable passive effects.
 * Centralizes the logic for checking if passive effects apply to specific targets.
 */
export class PassiveEffectMatcher {
    /**
     * Check if a retreat-prevention effect applies to a specific player and field position.
     * 
     * @param effect The passive effect to check
     * @param playerId The player ID to check
     * @param fieldIndex The field position to check (0 = active, 1+ = bench)
     * @returns True if the effect prevents retreat for the specified target
     */
    static isRetreatPreventedFor(
        effect: PassiveEffect,
        playerId: number,
        fieldIndex: number,
    ): boolean {
        // Check if this is a retreat-prevention effect
        if (effect.effect.type !== 'retreat-prevention') {
            return false;
        }
        
        const retreatEffect = effect.effect;
        
        // Check player criteria
        if (retreatEffect.target.player) {
            const targetPlayer = getRelativePlayer(retreatEffect.target.player, effect.sourcePlayer);
            if (targetPlayer !== playerId) {
                return false;
            }
        }
        
        // Check position criteria
        if (retreatEffect.target.position) {
            const isActive = fieldIndex === 0;
            if (retreatEffect.target.position === 'active' && !isActive) {
                return false;
            }
            if (retreatEffect.target.position === 'bench' && isActive) {
                return false;
            }
        }
        
        return true;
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
     * @param playerId The player ID to check
     * @param fieldIndex The field position to check (0 = active, 1+ = bench)
     * @returns Array of applicable retreat-prevention effects
     */
    static getApplicableRetreatPreventions(
        handlerData: HandlerData,
        playerId: number,
        fieldIndex: number,
    ): PassiveEffect[] {
        return handlerData.effects.activePassiveEffects.filter(effect => this.isRetreatPreventedFor(effect, playerId, fieldIndex),
        );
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
        const allEffects = controllers.effects.getPassiveEffectsByType('prevent-damage');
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
        
        const creature = handlerData.field.creatures[playerId]?.[fieldIndex];
        if (!creature) {
            return effectiveRetreatCost;
        }
        
        // Apply retreat cost modification effects
        for (const passiveEffect of handlerData.effects.activePassiveEffects) {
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

            const amount = getEffectValueFromView(effect.amount, handlerData, cardRepository, passiveEffect.sourcePlayer);
            if (effect.operation === 'decrease') {
                effectiveRetreatCost -= amount;
            } else {
                effectiveRetreatCost += amount;
            }
        }
        
        // Retreat cost cannot be negative
        return Math.max(0, effectiveRetreatCost);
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
        return handlerData.effects.activePassiveEffects.some(passiveEffect => passiveEffect.effect.type === 'prevent-energy-attachment'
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
        return handlerData.effects.activePassiveEffects.some(passiveEffect => passiveEffect.effect.type === 'prevent-attack'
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
     * @param playerId The player trying to play the card
     * @param cardType The type of card being played
     * @returns True if an active effect prevents playing that card type
     */
    static isPlayingPrevented(
        handlerData: HandlerData,
        playerId: number,
        cardType: GameCard['type'],
    ): boolean {
        return handlerData.effects.activePassiveEffects.some(({ effect, sourcePlayer }) => effect.type === 'prevent-playing'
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
        const instancedCreature = handlerData.field.creatures[playerId]?.[fieldIndex];
        if (!instancedCreature) {
            return baseRequirements;
        }
        const creature = toFieldCard(instancedCreature);
        
        // Collect the total applicable modifier of each energy type
        const totalModifiers = new Map<EnergyRequirementType, number>();
        
        for (const passiveEffect of handlerData.effects.activePassiveEffects) {
            const effect = passiveEffect.effect;
            if (effect.type !== 'attack-energy-cost-modifier') {
                continue;
            }
            
            // Check if this effect applies to the creature
            const matchesCriteria = FieldTargetCriteriaFilter.matchesFieldCriteria(
                effect.target.fieldCriteria || {},
                creature,
                cardRepository,
                handlerData.energy.attachedEnergyByInstance,
            );
            
            if (!matchesCriteria) {
                continue;
            }
            
            // Check player targeting
            if (effect.target.player
                && !matchesPlayerTarget(playerId, effect.target.player, passiveEffect.sourcePlayer)) {
                continue;
            }
            
            // Check position targeting
            if (effect.target.position) {
                const isActive = fieldIndex === 0;
                if (effect.target.position === 'active' && !isActive) {
                    continue;
                }
                if (effect.target.position === 'bench' && isActive) {
                    continue;
                }
            }
            
            // Extract the modifier amount
            const amount = getEffectValueFromView(effect.amount, handlerData, cardRepository, passiveEffect.sourcePlayer);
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
        const preventEffects = controllers.effects.getPassiveEffectsByType('status-prevention');
        if (preventEffects.length === 0) {
            return false;
        }

        const creature = controllers.field.getRawCardByPosition(playerId, fieldIndex);
        if (!creature) {
            return false;
        }

        const handlerData = ControllerUtils.createPlayerView(controllers, playerId);

        return preventEffects.some(passiveEffect => {
            const eff = passiveEffect.effect;
            // Check player criteria
            if (eff.target.player) {
                const expectedPlayerId = getRelativePlayer(eff.target.player, passiveEffect.sourcePlayer);
                if (expectedPlayerId !== playerId) {
                    return false;
                }
            }
            // Check position criteria
            if (eff.target.position) {
                const isActive = fieldIndex === 0;
                if (eff.target.position === 'active' && !isActive) {
                    return false;
                }
                if (eff.target.position === 'bench' && isActive) {
                    return false;
                }
            }
            // Check field criteria (including hasEnergy)
            if (eff.target.fieldCriteria) {
                if (!FieldTargetCriteriaFilter.matchesFieldCriteria(
                    eff.target.fieldCriteria,
                    controllers.field.getCardByPosition(playerId, fieldIndex)!,
                    controllers.cardRepository.cardRepository,
                    handlerData.energy?.attachedEnergyByInstance,
                )) {
                    return false;
                }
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
