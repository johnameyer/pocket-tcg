import { HandlerData } from '../game-handler.js';
import { CardRepository } from '../repository/card-repository.js';
import { EnergyController, AttachableEnergyType } from '../controllers/energy-controller.js';
import { StatusEffect } from '../controllers/status-effect-controller.js';
import { TurnCounterController } from '../controllers/turn-counter-controller.js';
import { getCurrentTemplateId, getFieldInstanceId, getCurrentInstanceId } from '../utils/field-card-utils.js';
import { fieldHasBenchSpace } from '../controllers/field-controller.js';
import { InstancedFieldCard } from '../repository/card-types.js';
import { EffectValidator } from './effect-validator.js';
import { AbilityEffectContext } from './effect-context.js';
import { isInRequiredPosition } from './position-gate.js';
import { PassiveEffectMatcher } from './passive-effect-matcher.js';

/**
 * ActionValidator provides HandlerData-based validation methods for game actions.
 * This centralizes validation logic that was previously duplicated in the intermediary handler.
 */
export class ActionValidator {
    /**
     * Checks if a creature was put into play or evolved this turn, so it cannot evolve until a later turn.
     */
    static wasPlayedThisTurn(creature: InstancedFieldCard, turnNumber: number): boolean {
        return creature.turnLastPlayed >= turnNumber;
    }

    /**
     * Checks if it is the player's first turn, when a creature cannot evolve unless an effect allows it.
     */
    static isEvolutionBlockedByFirstTurn(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, position: number): boolean {
        return TurnCounterController.isFirstTurnOf(handlerData.turnCounter, playerId, handlerData.turn)
            && !PassiveEffectMatcher.isExemptFromEvolutionTiming(handlerData, cardRepository, playerId, position, 'first-turn');
    }

    /**
     * Checks if a creature was played this turn, when it cannot evolve unless an effect allows it.
     */
    static isEvolutionBlockedByPlayedThisTurn(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, position: number): boolean {
        const creature = handlerData.field.creatures[playerId]?.[position];
        return creature !== undefined
            && ActionValidator.wasPlayedThisTurn(creature, handlerData.turnCounter.turnNumber)
            && !PassiveEffectMatcher.isExemptFromEvolutionTiming(handlerData, cardRepository, playerId, position, 'turn-played');
    }

    /**
     * Checks if a creature can evolve.
     */
    static canEvolveCreature(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, position: number): boolean {
        const creature = handlerData.field.creatures[playerId]?.[position];
        if (!creature) {
            return false; 
        }
        
        if (ActionValidator.isEvolutionBlockedByFirstTurn(handlerData, cardRepository, playerId, position)
            || ActionValidator.isEvolutionBlockedByPlayedThisTurn(handlerData, cardRepository, playerId, position)) {
            return false; 
        }

        // Evolving restamps the creature as played this turn, so a creature allowed to evolve the turn it was played still evolves once
        if (handlerData.turnState.evolvedInstancesThisTurn.includes(creature.evolutionStack[0].instanceId)) {
            return false;
        }
        
        const creatureData = cardRepository.getCreature(getCurrentTemplateId(creature));
        // getEvolutionsOf is a prebuilt O(1) reverse-evolution index - avoids
        // scanning every creature in the card database on every evolve-eligibility
        // check, which is a hot path during ISMCTS legal-action generation.
        return cardRepository.getEvolutionsOf(creatureData.name).length > 0;
    }
    
    /**
     * Checks if energy can be attached.
     */
    static canAttachEnergy(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, energyType?: string): boolean {
        // Check if energy is available (currentEnergy is not null)
        if (handlerData.energy.currentEnergy[playerId] === null || handlerData.energy.currentEnergy[playerId] === undefined) {
            return false;
        }
        
        if (EnergyController.isFirstTurnRestricted(handlerData.turnCounter)) {
            return false; 
        }
        
        const availableTypes = EnergyController.getAvailableEnergyTypes(handlerData.energy, playerId);
        
        if (energyType) {
            return availableTypes.includes(energyType as AttachableEnergyType);
        }
        
        return availableTypes.length > 0;
    }
    
    /**
     * Checks if energy can be attached to the creature at a field position.
     */
    static canAttachEnergyTo(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, position: number): boolean {
        return !!handlerData.field.creatures[playerId]?.[position]
            && this.canAttachEnergy(handlerData, cardRepository, playerId)
            && !PassiveEffectMatcher.isEnergyAttachmentPrevented(handlerData, cardRepository, playerId, position);
    }

    /**
     * Checks if a creature can retreat.
     */
    static canRetreat(handlerData: HandlerData, cardRepository: CardRepository, playerId: number): boolean {
        const activeCreature = handlerData.field.creatures[playerId]?.[0];
        if (!activeCreature) {
            return false; 
        }
        
        const benchedCreatures = handlerData.field.creatures[playerId].slice(1);
        if (benchedCreatures.length === 0 || handlerData.turnState.retreatedThisTurn) {
            return false; 
        }
        
        if (this.isRetreatPrevented(handlerData, cardRepository, playerId)) {
            return false;
        }
        
        return this.getRetreatEnergyShortfall(handlerData, cardRepository, playerId) === 0;
    }

    /**
     * Checks if the active creature is kept from retreating by a status condition or a retreat prevention effect.
     */
    static isRetreatPrevented(handlerData: HandlerData, cardRepository: CardRepository, playerId: number): boolean {
        const statusEffects = (handlerData.statusEffects?.activeStatusEffects[playerId] as unknown as StatusEffect[]) || [];
        const isAsleep = statusEffects.some((e: StatusEffect) => e.type === 'sleep');
        const isParalyzed = statusEffects.some((e: StatusEffect) => e.type === 'paralysis');
        
        return isAsleep || isParalyzed || PassiveEffectMatcher.getApplicableRetreatPreventions(handlerData, cardRepository, playerId, 0).length > 0;
    }

    /**
     * The retreat cost of the active creature, after any cost modifiers.
     */
    static getRetreatCost(handlerData: HandlerData, cardRepository: CardRepository, playerId: number): number {
        const baseCost = cardRepository.getCreature(getCurrentTemplateId(handlerData.field.creatures[playerId][0])).retreatCost;
        return PassiveEffectMatcher.calculateEffectiveRetreatCost(handlerData, cardRepository, playerId, 0, baseCost);
    }

    /**
     * The energy the active creature is still missing to pay its retreat cost.
     */
    static getRetreatEnergyShortfall(handlerData: HandlerData, cardRepository: CardRepository, playerId: number): number {
        const instanceId = getFieldInstanceId(handlerData.field.creatures[playerId][0]);
        return EnergyController.getEnergyShortfall(
            EnergyController.getAttachedEnergyByInstance(handlerData.energy, instanceId),
            [{ type: 'colorless', amount: this.getRetreatCost(handlerData, cardRepository, playerId) }],
        );
    }
    
    /**
     * Checks if a creature can use an attack.
     */
    static canUseAttack(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, attackIndex: number): boolean {
        const activeCreature = handlerData.field.creatures[playerId]?.[0];
        if (!activeCreature) {
            return false; 
        }
        
        const statusEffects = (handlerData.statusEffects?.activeStatusEffects[playerId] as unknown as StatusEffect[]) || [];
        const isAsleep = statusEffects.some((e: StatusEffect) => e.type === 'sleep');
        const isParalyzed = statusEffects.some((e: StatusEffect) => e.type === 'paralysis');
        
        if (isAsleep || isParalyzed) {
            return false;
        }
        
        const creatureData = cardRepository.getCreature(getCurrentTemplateId(activeCreature));
        
        if (attackIndex < 0 || attackIndex >= creatureData.attacks.length) {
            return false; 
        }
        
        return !PassiveEffectMatcher.isAttackPrevented(handlerData, cardRepository, playerId, 0)
            && this.hasAttackEnergy(handlerData, cardRepository, playerId, attackIndex);
    }
    
    /**
     * Checks if the active creature has the energy for an attack, after any cost modifiers.
     */
    static hasAttackEnergy(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, attackIndex: number): boolean {
        const activeCreature = handlerData.field.creatures[playerId]?.[0];
        if (!activeCreature) {
            return false;
        }

        const attack = cardRepository.getCreature(getCurrentTemplateId(activeCreature)).attacks[attackIndex];
        const requirements = PassiveEffectMatcher.getModifiedAttackEnergyRequirements(handlerData, cardRepository, playerId, 0, attack.energyRequirements);
        return EnergyController.canUseAttackByInstance(handlerData.energy, getFieldInstanceId(activeCreature), requirements);
    }

    /**
     * Checks if a card can be played.
     */
    static canPlayCard(handlerData: HandlerData, cardRepository: CardRepository, cardId: string, playerId: number): boolean {
        const hand = handlerData.hand.hand;
        const cardIndex = hand.findIndex(card => card.templateId === cardId);
        
        if (cardIndex === -1) {
            return false; 
        }
        
        const card = hand[cardIndex];
        
        if (PassiveEffectMatcher.isPlayingPrevented(handlerData, cardRepository, playerId, card.type)) {
            return false;
        }
        
        switch (card.type) {
            case 'creature':
                return this.canPlayCreatureCard(handlerData, cardRepository, cardId, playerId);
            case 'item':
                return this.canPlayItemCard(handlerData, cardRepository, cardId, playerId);
            case 'supporter':
                return this.canPlaySupporterCard(handlerData, cardRepository, cardId, playerId);
            case 'stadium':
                return this.canPlayStadiumCard(handlerData, cardRepository, cardId, playerId);
            case 'tool':
                return this.canPlayToolCard(handlerData, cardId, playerId);
            default:
                return false;
        }
    }
    
    /**
     * Checks if a creature card can be played.
     */
    private static canPlayCreatureCard(handlerData: HandlerData, cardRepository: CardRepository, cardId: string, playerId: number): boolean {
        const creatureData = cardRepository.getCreature(cardId);
        
        if (creatureData.previousStageName) {
            return false; 
        }
        
        return fieldHasBenchSpace(handlerData.field.creatures[playerId]);
    }
    
    /**
     * The view a played card's effects see: the card has left its player's hand by the time they resolve.
     */
    private static withoutPlayedCard(handlerData: HandlerData, cardId: string, playerId: number): HandlerData {
        const hand = [ ...handlerData.hand.hand ];
        const index = hand.findIndex(card => card.templateId === cardId);
        if (index === -1) {
            return handlerData;
        }
        hand.splice(index, 1);
        const sizes = handlerData.hand.sizes.map((size, player) => player === playerId ? size - 1 : size);
        return { ...handlerData, hand: { ...handlerData.hand, hand, sizes }};
    }

    /**
     * Checks if an item card can be played.
     */
    private static canPlayItemCard(handlerData: HandlerData, cardRepository: CardRepository, cardId: string, playerId: number): boolean {
        const itemData = cardRepository.getItem(cardId);
        if (!itemData) {
            return false; 
        }
        
        if (itemData.effects && itemData.effects.length > 0) {
            return EffectValidator.canApplyCardEffects(itemData.effects, this.withoutPlayedCard(handlerData, cardId, playerId), playerId, itemData.name, 'item', cardRepository);
        }
        
        return true;
    }
    
    /**
     * Checks if a supporter card can be played.
     */
    private static canPlaySupporterCard(handlerData: HandlerData, cardRepository: CardRepository, cardId: string, playerId: number): boolean {
        if (handlerData.turnState.supporterPlayedThisTurn) {
            return false; 
        }
        
        const supporterData = cardRepository.getSupporter(cardId);
        if (!supporterData) {
            return false; 
        }
        
        if (supporterData.effects && supporterData.effects.length > 0) {
            return EffectValidator.canApplyCardEffects(supporterData.effects, this.withoutPlayedCard(handlerData, cardId, playerId), playerId, supporterData.name, 'supporter', cardRepository);
        }
        
        return true;
    }
    
    /**
     * Checks if a stadium card can be played.
     */
    private static canPlayStadiumCard(handlerData: HandlerData, cardRepository: CardRepository, cardId: string, playerId: number): boolean {
        if (handlerData.turnState.stadiumPlayedThisTurn) {
            return false; 
        }
        
        const stadiumData = cardRepository.getStadium(cardId);
        if (!stadiumData) {
            return false; 
        }
        
        // Check if there's already a stadium with the same name
        const activeStadium = handlerData.stadium?.activeStadium;
        if (activeStadium && activeStadium.name === stadiumData.name) {
            return false; // Cannot play duplicate stadium
        }
        
        /*
         * Stadiums can always be played regardless of whether their effects can currently be applied
         * since they have persistent effects that may become relevant later
         */
        return true;
    }
    
    /**
     * Checks if a tool card can be played (requires a creature on field without a tool).
     */
    private static canPlayToolCard(handlerData: HandlerData, cardId: string, playerId: number): boolean {
        const creatures = handlerData.field?.creatures?.[playerId] ?? [];
        const attachedTools = handlerData.tools.attachedTools;
        return creatures.some(creature => {
            const fid = creature?.fieldInstanceId;
            return fid && !attachedTools[fid];
        });
    }

    /**
     * Checks if the active stadium has a usable manual effect this turn.
     */
    static canUseStadium(handlerData: HandlerData, cardRepository: CardRepository, playerId: number): boolean {
        const activeStadium = handlerData.stadium?.activeStadium;
        if (!activeStadium) {
            return false; 
        }

        const stadiumData = cardRepository.getStadium(activeStadium.templateId);
        if (!stadiumData) {
            return false; 
        }

        const trigger = stadiumData.trigger;
        if (!trigger) {
            return false; 
        }

        if (trigger.type === 'manual' && !trigger.unlimited) {
            const abilityKey = `${activeStadium.instanceId}-${stadiumData.name}`;
            if (handlerData.turnState.usedAbilitiesThisTurn?.includes(abilityKey)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Checks if a creature can use an ability.
     */
    static canUseAbility(handlerData: HandlerData, cardRepository: CardRepository, playerId: number, position: number): boolean {
        const creature = handlerData.field.creatures[playerId]?.[position];
        if (!creature) {
            return false; 
        }
        
        const creatureData = cardRepository.getCreature(getCurrentTemplateId(creature));
        if (!creatureData.ability) {
            return false; 
        }
        
        const ability = creatureData.ability;

        // Only manual abilities are used by the player; the rest apply or trigger on their own
        if (ability.trigger.type !== 'manual') {
            return false;
        }

        if (!isInRequiredPosition(ability, position)) {
            return false;
        }

        if (!ability.trigger.unlimited && handlerData.turnState.usedAbilitiesThisTurn.includes(`${getCurrentInstanceId(creature)}-${ability.name}`)) {
            return false;
        }

        if (ability.effects && ability.effects.length > 0) {
            const effectName = `${creatureData.name}'s ${ability.name}`;
            const instanceId = getCurrentInstanceId(creature);
            // Use an ability context so that 'source' position resolves correctly to this field position.
            const context: AbilityEffectContext = { type: 'ability', sourcePlayer: playerId, effectName, creatureInstanceId: instanceId, fieldPosition: position };
            return ability.effects.some(effect => EffectValidator.canApplyEffect(effect, handlerData, context, cardRepository));
        }

        return true;
    }
}
