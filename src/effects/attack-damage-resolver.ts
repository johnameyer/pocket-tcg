import { Controllers } from '../controllers/controllers.js';
import { CreatureAttack } from '../repository/card-types.js';
import { FieldCard } from '../controllers/field-controller.js';
import { DamageBoostEffect, DamageReductionEffect } from '../repository/effect-types.js';
import { PassiveEffect } from '../controllers/effect-controller.js';
import { PendingAttackDamage } from '../controllers/turn-state-controller.js';
import { getCreatureTypes } from '../utils/creature-utils.js';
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
     * Resolves the damage an attack prints (its base damage, however calculated, plus boosts its own effects give),
     * before weakness, passives and the damaged creature's defences, which AttackDamageResolver.modifyDamage applies.
     * 
     * @param controllers Game controllers
     * @param currentPlayer Current player ID
     * @param attackIndex Index of the attack being used
     * @param playercreature The creature using the attack
     * @returns The resolved damage amount or undefined if no damage calculation is needed
     */
    static resolvePrintedDamage(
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
        
        // The damage the attack prints, before anything about the creatures involved modifies it
        const baseDamage = typeof attack.damage === 'number' || attack.damage === undefined
            ? attack.damage || 0
            : this.resolveDynamicDamage(attack, controllers, context);

        // Attack effects that raise the attack's own damage
        let totalDamage = baseDamage;
        for (const effect of attack.effects ?? []) {
            if (effect.type === 'passive' && effect.modifier.type === 'damage-boost') {
                totalDamage += getEffectValue(effect.modifier.amount, controllers, context);
            }
        }

        return totalDamage;
    }

    /**
     * What a creature takes from the damage an attack has dealt it, once all of that damage is known.
     * This is the one place the order of operations lives:
     * weakness, then damage boosts (both only to the Defending creature, the opponent's Active at the time of the attack),
     * then damage prevention, then damage reduction (once, however many parts the damage arrived in).
     * Prevention and reduction belong to the damaged side and are scoped by their own source and target criteria,
     * so they reach any creature of the opponent those criteria allow. Damage to the attacker's own creatures is unmodified.
     *
     * @param controllers Game controllers
     * @param context The attack's effect context
     * @param damage All the damage the attack dealt to one creature
     * @returns The damage to apply
     */
    static modifyDamage(controllers: Controllers, context: AttackEffectContext, damage: PendingAttackDamage): number {
        if (damage.amount <= 0 || damage.playerId === context.sourcePlayer) {
            return Math.max(0, damage.amount);
        }

        const attacker = this.findCreature(controllers, context.sourcePlayer, context.attackerInstanceId);
        const target = this.findCreature(controllers, damage.playerId, damage.instanceId);

        let totalDamage = damage.amount;
        if (damage.instanceId === context.defenderInstanceId) {
            totalDamage += this.weaknessBonus(controllers, attacker, target);
            totalDamage += this.damageBoost(controllers, context, damage, attacker, target);
        }

        const prevented = PassiveEffectMatcher.getApplicableDamagePreventions(
            controllers, context.sourcePlayer, damage.attackerFieldIndex, damage.playerId, damage.fieldIndex,
        ).length > 0;
        if (prevented) {
            return 0;
        }

        return Math.max(0, totalDamage - this.damageReduction(controllers, context, damage, attacker, target));
    }

    private static findCreature(controllers: Controllers, playerId: number, instanceId: string): FieldCard {
        return controllers.field.getCards(playerId).find(card => card.instanceId === instanceId)!;
    }

    // +20 when the damaged creature is weak to the attacker's type
    private static weaknessBonus(controllers: Controllers, attacker: FieldCard, target: FieldCard): number {
        const attackerData = controllers.cardRepository.getCreature(attacker.templateId);
        const targetData = controllers.cardRepository.getCreature(target.templateId);
        return targetData.weakness !== undefined && (getCreatureTypes(attackerData) as string[]).includes(targetData.weakness) ? 20 : 0;
    }

    private static damageBoost(
        controllers: Controllers,
        context: AttackEffectContext,
        damage: PendingAttackDamage,
        attacker: FieldCard,
        target: FieldCard,
    ): number {
        let boost = 0;
        for (const passiveEffect of PassiveEffectMatcher.getPassiveEffectsByType(controllers, 'damage-boost')) {
            if (this.shouldApplyDamageBoost(passiveEffect.effect, passiveEffect, attacker, damage.attackerFieldIndex, context.sourcePlayer, target, damage.fieldIndex, damage.playerId, controllers)) {
                boost += getEffectValue(passiveEffect.effect.amount, controllers, PassiveEffectMatcher.getValueContext(passiveEffect));
            }
        }
        return boost;
    }

    private static damageReduction(
        controllers: Controllers,
        context: AttackEffectContext,
        damage: PendingAttackDamage,
        attacker: FieldCard,
        target: FieldCard,
    ): number {
        let reduction = 0;
        for (const passiveEffect of PassiveEffectMatcher.getPassiveEffectsByType(controllers, 'damage-reduction')) {
            if (this.shouldApplyDamageReduction(passiveEffect.effect, passiveEffect, attacker, damage.attackerFieldIndex, context.sourcePlayer, target, damage.fieldIndex, damage.playerId, controllers)) {
                reduction += getEffectValue(passiveEffect.effect.amount, controllers, PassiveEffectMatcher.getValueContext(passiveEffect));
            }
        }
        return reduction;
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
        
        return getEffectValue(attack.damage, controllers, context);
    }

    /**
     * Check if a damage boost should apply to the damaged creature.
     */
    private static shouldApplyDamageBoost(
        boost: DamageBoostEffect,
        passiveEffect: Pick<PassiveEffect, 'sourcePlayer' | 'toolInstanceId' | 'cardInstanceId'>,
        sourceCreature: FieldCard,
        sourceFieldIndex: number,
        attackingPlayerId: number,
        targetCreature: FieldCard,
        targetFieldIndex: number,
        defendingPlayerId: number,
        controllers: Controllers,
    ): boolean {
        return FieldTargetCriteriaFilter.matchesContextual(
            boost.damageSource, sourceCreature, sourceFieldIndex, attackingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(attackingPlayerId, sourceFieldIndex)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        ) && FieldTargetCriteriaFilter.matchesContextual(
            boost.target, targetCreature, targetFieldIndex, defendingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(defendingPlayerId, targetFieldIndex)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        );
    }

    private static shouldApplyDamageReduction(
        reduction: DamageReductionEffect,
        passiveEffect: Pick<PassiveEffect, 'sourcePlayer' | 'toolInstanceId' | 'cardInstanceId'>,
        sourceCreature: FieldCard,
        sourceFieldIndex: number,
        attackingPlayerId: number,
        targetCreature: FieldCard,
        targetFieldIndex: number,
        defendingPlayerId: number,
        controllers: Controllers,
    ): boolean {
        if (passiveEffect.sourcePlayer !== defendingPlayerId) {
            return false;
        }
        if (!FieldTargetCriteriaFilter.matchesContextual(
            reduction.target, targetCreature, targetFieldIndex, defendingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(defendingPlayerId, targetFieldIndex)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        )) {
            return false;
        }
        return FieldTargetCriteriaFilter.matchesContextual(
            reduction.damageSource, sourceCreature, sourceFieldIndex, attackingPlayerId, passiveEffect,
            controllers.field.getFieldInstanceId(attackingPlayerId, sourceFieldIndex)!, controllers.energy.getAttachedEnergyMap(), controllers.cardRepository.cardRepository,
        );
    }
}
