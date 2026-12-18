import { Controllers } from '../controllers/controllers.js';
import { CreatureAttack } from '../repository/card-types.js';
import { FieldCard } from '../controllers/field-controller.js';
import { DamageBoostEffect, DamageReductionEffect } from '../repository/effect-types.js';
import { PassiveEffect } from '../controllers/effect-controller.js';
import { EffectContext, AttackEffectContext } from './effect-context.js';
import { getEffectValue } from './effect-utils.js';
import { FieldTargetCriteriaFilter } from './filters/field-target-criteria-filter.js';
import { PassiveEffectMatcher } from './passive-effect-matcher.js';

/**
 * Utility class for resolving attack damage based on various damage calculation types.
 * This centralizes the attack damage resolution logic that was previously in the event handler.
 */
export class AttackDamageResolver {
    /**
     * Resolves the damage for an attack based on its damage calculation type.
     * 
     * @param controllers Game controllers
     * @param currentPlayer Current player ID
     * @param attackIndex Index of the attack being used
     * @param playercreature The creature using the attack
     * @returns The resolved damage amount or undefined if no damage calculation is needed
     */
    static resolveDamage(
        controllers: Controllers,
        currentPlayer: number,
        attackIndex: number,
        playercreatureInstanceId: string,
    ): number | undefined {
        /*
         * TODO: Do we not have a method on the field controller to find by instance id? Can we add one? Or should we change how this is defined to be by player id / bench index
         * Find the creature by instance ID - check active and bench
         */
        let playercreature = controllers.field.getCardByPosition(currentPlayer, 0);
        
        // If not the active creature, check the bench
        if (playercreature?.instanceId !== playercreatureInstanceId) {
            const benchedcreature = controllers.field.getCards(currentPlayer);
            const benchedMatch = benchedcreature.find(p => p?.instanceId === playercreatureInstanceId);
            
            // If found on bench, use that creature
            if (benchedMatch) {
                playercreature = benchedMatch;
            }
        }
        
        // If creature not found at all, return undefined
        if (!playercreature) {
            return undefined; 
        }
        
        const creatureData = controllers.cardRepository.getCreature(playercreature.templateId);
        if (!creatureData || !creatureData.attacks || attackIndex >= creatureData.attacks.length) {
            return undefined;
        }
        
        const attack = creatureData.attacks[attackIndex];
        
        // Create context for damage calculation and boost validation
        // The defender (targetId, index 0) is always the opponent's active creature
        const targetId = (currentPlayer + 1) % controllers.players.count;
        const targetCreatureForContext = controllers.field.getCardByPosition(targetId, 0);
        if (!targetCreatureForContext) {
            throw new Error(`No active creature found for player ${targetId} during attack`);
        }
        const context: AttackEffectContext = {
            type: 'attack',
            sourcePlayer: currentPlayer,
            effectName: `${creatureData.name}'s ${attack.name}`,
            attackerInstanceId: playercreature.instanceId,
            defenderInstanceId: targetCreatureForContext.instanceId,
            defenderPlayerId: targetId,
        };
        
        // Calculate base damage
        let baseDamage: number;
        if (typeof attack.damage === 'number' || attack.damage === undefined) {
            baseDamage = attack.damage || 0;
        } else {
            baseDamage = this.resolveDynamicDamage(attack, controllers, context);
        }
        
        let totalDamage = baseDamage;
        
        // Apply weakness bonus (+20 damage if target is weak to attacker's type)
        const targetcreature = targetCreatureForContext;
        if (targetcreature && totalDamage > 0) {
            const attackerData = controllers.cardRepository.getCreature(playercreature.templateId);
            const targetData = controllers.cardRepository.getCreature(targetcreature.templateId);
            if (targetData.weakness === attackerData.type) {
                totalDamage += 20; // +20 weakness damage
            }
        }
        
        // Apply damage boosts from passive effects (with condition checking)
        const damageBoostEffects = controllers.effects.getPassiveEffectsByType('damage-boost');
        for (const passiveEffect of damageBoostEffects) {
            const boost = passiveEffect.effect;
            if (this.shouldApplyDamageBoost(boost, passiveEffect, playercreature, currentPlayer, targetcreature, targetId, controllers)) {
                const amount = getEffectValue(boost.amount, controllers, PassiveEffectMatcher.getValueContext(passiveEffect));
                totalDamage += amount;
            }
        }
        
        // Apply damage boosts from attack effects (with condition checking)
        if (attack.effects) {
            for (const effect of attack.effects) {
                if (effect.type === 'passive' && effect.modifier.type === 'damage-boost') {
                    const boostAmount = getEffectValue(effect.modifier.amount, controllers, context);
                    totalDamage += boostAmount;
                }
            }
        }
        
        /*
         * Apply damage reductions from passive effects
         * Only apply reductions belonging to the DEFENDING player (opponent of currentPlayer)
         */
        const defendingPlayer = 1 - currentPlayer;
        const damageReductionEffects = controllers.effects.getPassiveEffectsByType('damage-reduction');
        for (const passiveEffect of damageReductionEffects) {
            if (!this.shouldApplyDamageReduction(
                passiveEffect.effect,
                passiveEffect,
                playercreature,
                targetcreature,
                currentPlayer,
                defendingPlayer,
                controllers,
            )) {
                continue;
            }
            
            const reduction = passiveEffect.effect;
            const amount = getEffectValue(reduction.amount, controllers, PassiveEffectMatcher.getValueContext(passiveEffect));
            totalDamage = Math.max(0, totalDamage - amount);
        }
        
        // Check for damage prevention from passive effects
        if (playercreature) {
            // The attacker is always the active creature (position 0)
            const applicablePreventions = PassiveEffectMatcher.getApplicableDamagePreventions(
                controllers,
                currentPlayer,
                0, // Active creature is always at position 0
                targetId,
                0,
            );
            if (applicablePreventions.length > 0) {
                totalDamage = 0;
            }
        }
        
        // Ensure damage is not negative
        totalDamage = Math.max(0, totalDamage);
        
        return totalDamage;
    }
    
    /**
     * Resolves dynamic damage based on the attack's damage calculation type.
     * 
     * @param attack The attack with dynamic damage
     * @param context Effect context for the attack
     * @returns The resolved damage amount
     */
    static resolveDynamicDamage(attack: CreatureAttack, controllers: Controllers, context: EffectContext): number {
        if (typeof attack.damage === 'number' || attack.damage === undefined) {
            return attack.damage || 0;
        }
        
        /*
         * TODO can we swap this all for getEffectValue(attack.damage)?
         * Handle different damage calculation types
         */
        if (attack.damage.type === 'multiplication') {
            const subValue = getEffectValue(attack.damage.base, controllers, context);
            const multiplierValue = getEffectValue(attack.damage.multiplier, controllers, context);
            return multiplierValue * subValue;
        } else if (attack.damage.type === 'coin-flip') {
            // Handle coin flip damage
            const isHeads = controllers.coinFlip.performCoinFlip();
            return isHeads ? attack.damage.headsValue : attack.damage.tailsValue;
        } else if (attack.damage.type === 'addition') {
            // Handle addition damage (like Poipole's 2-Step)
            return attack.damage.values.reduce((sum: number, value) => sum + getEffectValue(value, controllers, context), 0);
        } else if (attack.damage.type === 'conditional') {
            /*
             * Handle conditional damage
             * Get the attacking creature (from source player, active position)
             */
            const attackingCreature = controllers.field.getRawCardByPosition(
                context.sourcePlayer,
                0,
            );
            if (!attackingCreature) {
                return 0;
            }
            
            const conditionMet = FieldTargetCriteriaFilter.matchesFieldCriteria(
                attack.damage.condition,
                attackingCreature,
                controllers.field.getFieldInstanceId(context.sourcePlayer, 0)!,
                controllers.cardRepository.cardRepository,
                controllers.energy.getAttachedEnergyMap(),
            );
            return conditionMet 
                ? getEffectValue(attack.damage.trueValue, controllers, context) 
                : getEffectValue(attack.damage.falseValue, controllers, context);
        } else if (attack.damage.type === 'constant') {
            // Handle constant damage
            return attack.damage.value;
        }
        
        return 0;
    }
    
    /**
     * Check if a damage boost should apply to the current target.
     */
    private static shouldApplyDamageBoost(
        boost: DamageBoostEffect,
        passiveEffect: Pick<PassiveEffect, 'sourcePlayer' | 'toolInstanceId' | 'cardInstanceId'>,
        sourceCreature: FieldCard | undefined,
        attackingPlayerId: number,
        targetCreature: FieldCard | undefined,
        defendingPlayerId: number,
        controllers: Controllers,
    ): boolean {
        if (!sourceCreature || !targetCreature) {
            return false;
        }
        return FieldTargetCriteriaFilter.matchesContextual(
            boost.damageSource, sourceCreature, 0, attackingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(attackingPlayerId, 0)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        ) && FieldTargetCriteriaFilter.matchesContextual(
            boost.target, targetCreature, 0, defendingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(defendingPlayerId, 0)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        );
    }

    private static shouldApplyDamageReduction(
        reduction: DamageReductionEffect,
        passiveEffect: Pick<PassiveEffect, 'sourcePlayer' | 'toolInstanceId' | 'cardInstanceId'>,
        sourceCreature: FieldCard | undefined,
        targetCreature: FieldCard | undefined,
        attackingPlayerId: number,
        defendingPlayerId: number,
        controllers: Controllers,
    ): boolean {
        if (!sourceCreature || !targetCreature) {
            return false;
        }
        if (passiveEffect.sourcePlayer !== defendingPlayerId) {
            return false;
        }
        if (!FieldTargetCriteriaFilter.matchesContextual(
            reduction.target, targetCreature, 0, defendingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(defendingPlayerId, 0)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        )) {
            return false;
        }
        return FieldTargetCriteriaFilter.matchesContextual(
            reduction.damageSource, sourceCreature, 0, attackingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(attackingPlayerId, 0)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        );
    }
    
    /**
     * Check if damage should be prevented based on the source creature.
     */
    private static shouldPreventDamage(
        prevention: { sourcePlayer: number; effectName: string },
        sourcecreature: FieldCard | undefined,
        controllers: Controllers,
        context: EffectContext,
    ): boolean {
        if (!sourcecreature) {
            return false; 
        }
        
        /*
         * Find the original effect that created this prevention to check its source restrictions
         * For now, we'll use a simple heuristic based on the effect name
         */
        const sourceData = controllers.cardRepository.getCreature(sourcecreature.templateId);
        
        // Check if this prevention only applies to ex sources
        if (prevention.effectName.includes('Prevent Ex')) {
            // Only prevent damage from ex creatures
            return sourceData.attributes?.ex === true;
        }
        
        // Default: prevent all damage (no source restrictions)
        return true;
    }
    
}
