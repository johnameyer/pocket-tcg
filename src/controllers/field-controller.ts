import { GenericControllerProvider, GenericHandlerController, GlobalController, SystemHandlerParams } from '@cards-ts/core';
import { CreatureData, InstancedFieldCard } from '../repository/card-types.js';
import { FieldCardDestination } from '../repository/effect-types.js';
import { ResponseMessage } from '../messages/response-message.js';
import { GameHandlerParams } from '../game-handler-params.js';
import { getCurrentTemplateId, getFieldInstanceId, toFieldCard, createInstancedFieldCard, addEvolution } from '../utils/field-card-utils.js';
import { getEffectiveMaxHp } from '../utils/effective-hp.js';
import { CardRepositoryController } from './card-repository-controller.js';
import { ToolController } from './tool-controller.js';
import { EnergyController } from './energy-controller.js';
import { StatusEffectController } from './status-effect-controller.js';
import { DiscardController } from './discard-controller.js';
import { EffectController } from './effect-controller.js';
import { TurnCounterController } from './turn-counter-controller.js';
import { HandController } from './hand-controller.js';
import { DeckController } from './deck-controller.js';

/** The most creatures a player can have on their bench */
export const MAX_BENCH_SIZE = 3;

/** A field holds the active creature and up to MAX_BENCH_SIZE benched ones */
export const MAX_FIELD_SIZE = 1 + MAX_BENCH_SIZE;

/**
 * Whether a field, given as its creatures with the active one first, has room on the bench for another.
 * Works on the controller's state and on a handler's view of the field alike.
 */
export function fieldHasBenchSpace(fieldCreatures: readonly unknown[] | undefined): boolean {
    return (fieldCreatures?.length ?? 0) < MAX_FIELD_SIZE;
}

export type FieldCard = {
    instanceId: string; // Unique instance ID for this specific card copy
    damageTaken: number;
    templateId: string; // Card template ID for the card
    turnPlayed?: number; // Track when the card was played for evolution restrictions
    movedToActiveThisTurn: boolean; // Whether the card moved from the Bench to the Active Spot this turn
};

export type EnrichedFieldCard = FieldCard & { data: CreatureData };

/*
 * Whether a player's Active card is leaving the field. A departing Active stays in
 * position 0 (keeping the Bench positions stable) until the player promotes a
 * Benched card, at which point it is sent to its destination.
 */
export type ActiveDeparture = { type: 'none' } | { type: 'departing', destination: FieldCardDestination };

export type FieldState = {
    /*
     * Creatures for each player - position 0 is active, 1+ are bench
     * Internal state uses InstancedFieldCard for evolution tracking
     */
    creatures: InstancedFieldCard[][];
    // Track if each player can evolve their active card
    canEvolveActive?: boolean[];
    // Whether each player's Active is leaving the field and awaiting a promotion
    activeDepartures: ActiveDeparture[];
};

type FieldDependencies = {
    players: GenericHandlerController<ResponseMessage, GameHandlerParams & SystemHandlerParams>,
    cardRepository: CardRepositoryController,
    tools: ToolController,
    energy: EnergyController,
    statusEffects: StatusEffectController,
    discard: DiscardController,
    effects: EffectController,
    turnCounter: TurnCounterController,
    hand: HandController,
    deck: DeckController,
};

export class FieldControllerProvider implements GenericControllerProvider<FieldState, FieldDependencies, FieldController> {
    controller(state: FieldState, controllers: FieldDependencies): FieldController {
        return new FieldController(state, controllers);
    }

    initialState(controllers: FieldDependencies): FieldState {
        // Initialize with creatures array for each player
        return {
            creatures: new Array(controllers.players.count).fill(undefined)
                .map(() => []),
            canEvolveActive: new Array(controllers.players.count).fill(false),
            activeDepartures: new Array(controllers.players.count).fill(undefined)
                .map((): ActiveDeparture => ({ type: 'none' })),
        };
    }

    dependencies() {
        return { players: true, cardRepository: true, tools: true, energy: true, statusEffects: true, discard: true, effects: true, turnCounter: true, hand: true, deck: true } as const;
    }
}

export class FieldController extends GlobalController<FieldState, FieldDependencies> {
    validate() {
        if (!Array.isArray(this.state.creatures)) {
            throw new Error('Shape of object is wrong');
        }

        // Build set of valid field instance IDs
        const validFieldInstanceIds = new Set<string>();
        for (let player = 0; player < this.state.creatures.length; player++) {
            const creatures = this.state.creatures[player];
            for (const creature of creatures) {
                if ('fieldInstanceId' in creature) {
                    validFieldInstanceIds.add(creature.fieldInstanceId);
                }
                if (creature.evolutionStack) {
                    for (const card of creature.evolutionStack) {
                        try {
                            this.controllers.cardRepository.getCreature(card.templateId);
                        } catch (error) {
                            const errorMessage = error instanceof Error ? error.message : String(error);
                            throw new Error(`Invalid creature templateId "${card.templateId}" for player ${player}: ${errorMessage}`);
                        }
                    }
                }
            }
        }

        // Validate that only field creatures have energy attached
        const instancesWithEnergy = this.controllers.energy.getInstancesWithEnergy();
        for (const instanceId of instancesWithEnergy) {
            if (!validFieldInstanceIds.has(instanceId)) {
                throw new Error(`Energy attached to non-existent field card instance "${instanceId}". Valid instances: ${Array.from(validFieldInstanceIds).join(', ')}`);
            }
        }

        // Validate that only field creatures have tools attached
        const instancesWithTools = this.controllers.tools.getInstancesWithTools();
        for (const instanceId of instancesWithTools) {
            if (!validFieldInstanceIds.has(instanceId)) {
                throw new Error(`Tool attached to non-existent field card instance "${instanceId}". Valid instances: ${Array.from(validFieldInstanceIds).join(', ')}`);
            }
        }
    }

    // Get the card at a specific position for a player
    public getCardByPosition(playerId: number, position: number): EnrichedFieldCard | undefined {
        const card = this.state.creatures[playerId]?.[position];
        if (!card) {
            return undefined; 
        }
        
        const fieldCard = toFieldCard(card);
        const data = this.controllers.cardRepository.getCreature(fieldCard.templateId);
        return { ...fieldCard, data };
    }

    // Get all cards for a player
    public getCards(playerId: number): EnrichedFieldCard[] {
        return this.state.creatures[playerId]?.map(card => {
            const fieldCard = toFieldCard(card);
            const data = this.controllers.cardRepository.getCreature(fieldCard.templateId);
            return { ...fieldCard, data };
        }) || [];
    }

    // Get raw field card data (without enrichment) - for internal use
    public getRawCardByPosition(playerId: number, position: number): FieldCard | undefined {
        const card = this.state.creatures[playerId]?.[position];
        if (!card) {
            return undefined;
        }
        return toFieldCard(card);
    }

    /**
     * Get the raw InstancedFieldCard at a specific position, preserving the full evolution stack.
     * Used by effect handlers that need to operate on the complete card history.
     *
     * @param playerId The player whose field to inspect
     * @param position The position on the field (0 = active, 1+ = bench)
     * @returns The InstancedFieldCard at that position, or undefined if none exists
     */
    public getInstancedCardByPosition(playerId: number, position: number): InstancedFieldCard | undefined {
        return this.state.creatures[playerId]?.[position];
    }

    /**
     * Remove a field card at a given position, sending its cards to the destination.
     * Energy, tools, passive effects and (for the Active) conditions are cleaned up immediately.
     *
     * An Active with Benched cards behind it departs instead: it stays in position 0 until the
     * player promotes a replacement via promoteToBattle, so Bench positions never shift under
     * the player's choice. An Active with no Bench leaves the field straight away.
     *
     * @param playerId The player whose field card to remove
     * @param fieldIndex The position on the field (0 = active, 1+ = bench)
     * @param destination Where the card and its evolution stack go
     */
    public removeFieldCard(playerId: number, fieldIndex: number, destination: FieldCardDestination): void {
        const creatures = this.state.creatures[playerId];
        const card = creatures[fieldIndex];
        if (!card) {
            throw new Error(`No card found for player ${playerId} at position ${fieldIndex} to remove`);
        }

        this.detachFromField(playerId, card);

        if (fieldIndex === 0) {
            this.controllers.statusEffects.clearAllStatusEffects(playerId);
            this.state.activeDepartures[playerId] = { type: 'departing', destination };
        } else {
            creatures.splice(fieldIndex, 1);
            this.sendToDestination(playerId, card, destination);
        }

        // A departing Active with nothing left to promote leaves the field now
        if (this.needsPromotion(playerId) && !this.hasRemainingCards(playerId)) {
            this.completeDeparture(playerId);
        }
    }

    // Whether a player's Active has departed and they must promote a Benched card to replace it
    public needsPromotion(playerId: number): boolean {
        return this.state.activeDepartures[playerId].type === 'departing';
    }

    // Clean up energy, passive effects and tools attached to a card leaving the field
    private detachFromField(playerId: number, card: InstancedFieldCard): void {
        const { fieldInstanceId } = card;
        this.controllers.energy.removeAllEnergyFromInstance(playerId, fieldInstanceId);
        this.controllers.effects.clearEffectsForInstance(fieldInstanceId);
        const attachedTool = this.controllers.tools.getAttachedTool(fieldInstanceId);
        if (attachedTool) {
            this.controllers.effects.clearEffectsForTool(attachedTool.instanceId, fieldInstanceId);
            // Tools are always discarded when the creature leaves the field
            this.controllers.tools.discardTool(playerId, fieldInstanceId);
        }
    }

    // Move a card (with its whole evolution stack) that has left the field to its destination
    private sendToDestination(playerId: number, card: InstancedFieldCard, destination: FieldCardDestination): void {
        if (destination === 'discard') {
            this.controllers.discard.discardFieldCard(playerId, card);
            return;
        }
        const gameCards = card.evolutionStack.map(stackCard => ({
            instanceId: stackCard.instanceId,
            templateId: stackCard.templateId,
            type: 'creature' as const,
        }));
        if (destination === 'hand') {
            this.controllers.hand.getHand(playerId).push(...gameCards);
        } else {
            for (const gameCard of gameCards) {
                this.controllers.deck.addCard(playerId, gameCard);
            }
            this.controllers.deck.shuffle(playerId);
        }
    }

    // Send the departing Active to its destination, vacating position 0
    private completeDeparture(playerId: number): void {
        const departure = this.state.activeDepartures[playerId];
        if (departure.type !== 'departing') {
            throw new Error(`Player ${playerId}'s Active is not departing`);
        }
        const [ outgoingCard ] = this.state.creatures[playerId].splice(0, 1);
        this.state.activeDepartures[playerId] = { type: 'none' };
        this.sendToDestination(playerId, outgoingCard, departure.destination);
    }

    /*
     * Get the field instance ID for a card at a specific position
     * This ID persists through evolution and is used for energy/tool attachments
     */
    public getFieldInstanceId(playerId: number, position: number): string | undefined {
        const card = this.state.creatures[playerId]?.[position];
        if (!card) {
            return undefined; 
        }
        return getFieldInstanceId(card);
    }

    // Apply damage to a card at any position and return the actual damage applied
    public applyDamage(playerId: number, damage: number, position: number = 0): number {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        const card = this.state.creatures[playerId]?.[position];
        
        // Check if card exists
        if (!card) {
            throw new Error(`No card found for player ${playerId} at position ${position} when applying damage`);
        }
        
        const templateId = getCurrentTemplateId(card);
        
        // Check if templateId exists
        if (!templateId) {
            throw new Error(`No templateId found for player ${playerId}'s card at position ${position} when applying damage`);
        }
        
        const totalMaxHp = this.getMaxHp(playerId, position);
        
        // Cap damage to prevent health from going negative
        const actualDamage = Math.min(totalMaxHp - card.damageTaken, damage);
        if (actualDamage > 0) {
            this.state.creatures[playerId][position].damageTaken += actualDamage;
        }
        
        return actualDamage;
    }
    
    // Heal a card and return the actual healing done
    public healDamage(playerId: number, healing: number): number {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        const card = this.state.creatures[playerId]?.[0]; // Active card is at position 0
        
        // Check if card exists
        if (!card) {
            throw new Error(`No active card found for player ${playerId} when healing damage`);
        }
        
        // Cap healing to prevent health from going above max
        const actualHealing = Math.min(card.damageTaken, healing);
        if (actualHealing > 0) {
            this.state.creatures[playerId][0].damageTaken -= actualHealing;
        }
        
        return actualHealing;
    }
    
    // Heal a benched card and return the actual healing done
    public healBenchedCard(playerId: number, benchIndex: number, healing: number): number {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        const benchPosition = benchIndex + 1; // Bench starts at position 1
        if (benchPosition < 1 || benchPosition >= this.state.creatures[playerId].length) {
            throw new Error(`Invalid bench index: ${benchIndex}`);
        }
        
        const card = this.state.creatures[playerId][benchPosition];
        
        // Cap healing to prevent health from going above max
        const actualHealing = Math.min(card.damageTaken, healing);
        if (actualHealing > 0) {
            this.state.creatures[playerId][benchPosition].damageTaken -= actualHealing;
        }
        
        return actualHealing;
    }
    
    // Attack the opponent's card
    public attack(attackerId: number, attackIndex: number, resolvedDamage?: number) {
        // Find the target (opponent)
        const targetId = (attackerId + 1) % this.controllers.players.count;
        const attackerCard = this.state.creatures[attackerId]?.[0]; // Active card is at position 0
        
        // Check if attacker card exists
        if (!attackerCard) {
            throw new Error(`No active card found for attacker ${attackerId}`);
        }
        
        // Check if target card exists
        if (!this.state.creatures[targetId]?.[0]) {
            throw new Error(`No active card found for target ${targetId}`);
        }
        
        // Get card data and attack
        const attackerTemplateId = getCurrentTemplateId(attackerCard);
        const cardData = this.controllers.cardRepository.getCreature(attackerTemplateId);
        if (attackIndex >= cardData.attacks.length) {
            throw new Error(`Invalid attack index for card ID ${attackerTemplateId}`);
        }
        
        const attack = cardData.attacks[attackIndex];
        
        // Use resolved damage if provided, otherwise calculate simple damage
        let damageAmount: number;
        if (resolvedDamage !== undefined) {
            damageAmount = resolvedDamage;
        } else {
            // Fallback to simple damage calculation
            damageAmount = typeof attack.damage === 'number' ? attack.damage : 0;
        }
        
        const actualDamage = this.applyDamage(targetId, damageAmount);
        
        // Check if knocked out
        const isKnockedOut = this.isKnockedOut(targetId);
        
        // Return the result of the attack
        return {
            attacker: this.getCardByPosition(attackerId, 0),
            target: this.getCardByPosition(targetId, 0),
            damage: actualDamage,
            isKnockedOut: isKnockedOut,
        };
    }

    // Check if a player's active card is knocked out
    public isKnockedOut(playerId: number): boolean {
        const card = this.state.creatures[playerId]?.[0]; // Active card is at position 0
        
        // If there's no active card, the player has no creatures (already defeated)
        // A departing Active has already been dealt with and is no longer in play
        if (!card || this.needsPromotion(playerId)) {
            return false;
        }
        
        return card.damageTaken >= this.getMaxHp(playerId, 0);
    }

    // Max HP of the card at a field position, including passive HP bonus effects
    public getMaxHp(playerId: number, fieldIndex: number): number {
        return getEffectiveMaxHp(
            this.controllers.cardRepository.cardRepository,
            this.controllers.effects.getPassiveEffectsByType('hp-bonus'),
            this.state.creatures[playerId][fieldIndex],
            playerId,
            fieldIndex,
        );
    }

    // Retreat active creature with a bench creature
    public retreat(playerId: number, benchIndex: number): boolean {
        const activeCard = this.state.creatures[playerId]?.[0];
        const benchCards = this.state.creatures[playerId].slice(1);
        
        if (!activeCard || benchIndex < 0 || benchIndex >= benchCards.length) {
            return false;
        }
        
        if (!benchCards[benchIndex]) {
            return false;
        }
        
        // Note: Energy payment is handled by the event handler
        this.forceSwitch(playerId, benchIndex);

        return true;
    }
    
    // Check if a player has any cards left (benched cards)
    public hasRemainingCards(playerId: number): boolean {
        return this.state.creatures[playerId].length > 1; // More than just active card
    }
    
    // Check if a player has any creatures left at all (active or benched)
    public hasAnyCreatures(playerId: number): boolean {
        return this.state.creatures[playerId].length > 0;
    }
    
    // Set the active card for a player
    public setActiveCard(playerId: number, templateId: string, instanceId?: string): void {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        // Vet validity of card
        this.controllers.cardRepository.getCreature(templateId);
        
        // Ensure the player's creatures array exists
        if (!this.state.creatures[playerId]) {
            this.state.creatures[playerId] = [];
        }
        
        // Use provided instanceId or generate a new one
        const cardInstanceId = instanceId ?? `${templateId}-${Date.now()}-${Math.random()}`;
        
        this.state.creatures[playerId][0] = createInstancedFieldCard(
            cardInstanceId,
            templateId,
            0,
        );
    }
    
    // Add a card to a player's bench
    /** Whether a player has room on their bench */
    public hasBenchSpace(playerId: number): boolean {
        return fieldHasBenchSpace(this.state.creatures[playerId]);
    }

    public addToBench(playerId: number, templateId: string, instanceId?: string): boolean {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        // Ensure the player's creatures array exists
        if (!this.state.creatures[playerId]) {
            this.state.creatures[playerId] = [];
        }
        
        if (!this.hasBenchSpace(playerId)) {
            return false;
        }
        
        // Vet validity of card
        this.controllers.cardRepository.getCreature(templateId);

        // Use provided instanceId or generate a new one
        const cardInstanceId = instanceId ?? `${templateId}-${Date.now()}-${Math.random()}`;

        this.state.creatures[playerId].push(createInstancedFieldCard(
            cardInstanceId,
            templateId,
            this.controllers.turnCounter.getTurnNumber(),
        ));

        return true;
    }

    
    // Replace a departing Active with a Benched card, sending the departing card to its destination
    public promoteToBattle(playerId: number, benchIndex: number) {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }

        const benchPosition = benchIndex + 1; // Bench starts at position 1
        if (benchPosition < 1 || benchPosition >= this.state.creatures[playerId].length) {
            throw new Error(`Invalid bench index: ${benchIndex}`);
        }

        // Take the chosen card off the Bench before the Active leaves and positions shift
        const [ card ] = this.state.creatures[playerId].splice(benchPosition, 1);
        this.completeDeparture(playerId);
        this.state.creatures[playerId].unshift(this.enterActive(card));
    }

    // Evolve the active card for a player
    public evolveActiveCard(playerId: number, evolutionTemplateId: string, evolutionInstanceId?: string, turnNumber?: number): boolean {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        const cardData = this.controllers.cardRepository.getCreature(evolutionTemplateId);
        if (!cardData) {
            throw new Error(`Card not found: ${evolutionTemplateId}`);
        }
        
        const oldCard = this.state.creatures[playerId][0];
        
        /*
         * Use the evolution card's instanceId for the new form (it will be added to evolutionStack)
         * Note: evolutionInstanceId comes from the card in hand
         */
        const newInstanceId = evolutionInstanceId ?? `${evolutionTemplateId}-${Date.now()}-${Math.random()}`;
        
        // Evolving removes conditions
        this.controllers.statusEffects.clearAllStatusEffects(playerId);
        
        // Add the evolution to the stack (keeping all previous forms)
        this.state.creatures[playerId][0] = addEvolution(
            oldCard,
            newInstanceId,
            evolutionTemplateId,
            turnNumber ?? 0,
        );
        
        return true;
    }
    
    // Evolve a benched card for a player
    public evolveBenchedCard(playerId: number, benchIndex: number, evolutionTemplateId: string, evolutionInstanceId?: string, turnNumber?: number): boolean {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        const benchPosition = benchIndex + 1; // Bench starts at position 1
        if (benchPosition < 1 || benchPosition >= this.state.creatures[playerId].length) {
            throw new Error(`Invalid bench index: ${benchIndex}`);
        }
        
        const cardData = this.controllers.cardRepository.getCreature(evolutionTemplateId);
        if (!cardData) {
            throw new Error(`Card not found: ${evolutionTemplateId}`);
        }
        
        const oldCard = this.state.creatures[playerId][benchPosition];
        
        // Use provided instanceId or generate a new one for the evolution
        const newInstanceId = evolutionInstanceId ?? `${evolutionTemplateId}-${Date.now()}-${Math.random()}`;
        
        // Add the evolution to the stack (keeping previous forms)
        this.state.creatures[playerId][benchPosition] = addEvolution(
            oldCard,
            newInstanceId,
            evolutionTemplateId,
            turnNumber ?? 0,
        );
        
        return true;
    }

    // Update evolution availability for a player
    public updateCanEvolveActive(playerId: number, canEvolve: boolean): void {
        if (!this.state.canEvolveActive) {
            this.state.canEvolveActive = new Array(this.controllers.players.count).fill(false);
        }
        this.state.canEvolveActive[playerId] = canEvolve;
    }

    public getPlayedCards(playerId: number): EnrichedFieldCard[] {
        // Return all cards on the field (active + bench)
        return this.getCards(playerId);
    }

    public forceEvolveCard(playerId: number, templateId: string): boolean {
        // Force evolve the active card
        return this.evolveActiveCard(playerId, templateId);
    }

    public forceSwitch(playerId: number, benchIndex: number): void {
        if (playerId < 0 || playerId >= this.state.creatures.length) {
            throw new Error(`Invalid player ID: ${playerId}`);
        }
        
        const benchPosition = benchIndex + 1; // Bench starts at position 1
        if (benchPosition < 1 || benchPosition >= this.state.creatures[playerId].length) {
            throw new Error(`Invalid bench index: ${benchIndex}`);
        }
        
        // Get the current active card and the bench card
        const activeCard = this.state.creatures[playerId][0];
        const benchCard = this.state.creatures[playerId][benchPosition];
        
        // Moving to the bench removes conditions
        this.controllers.statusEffects.clearAllStatusEffects(playerId);
        
        // Swap them
        this.state.creatures[playerId][0] = this.enterActive(benchCard);
        this.state.creatures[playerId][benchPosition] = activeCard;
    }

    /**
     * The one place a Benched card takes the Active Spot (retreating, switch effects and promotion
     * after a Knock Out all end here), recording that it moved there this turn.
     */
    private enterActive(benchCard: InstancedFieldCard): InstancedFieldCard {
        return { ...benchCard, movedToActiveThisTurn: true };
    }

    // Forget which cards moved to the Active Spot, as that only holds for the turn it happened in
    public clearMovedToActive(): void {
        for (const creatures of this.state.creatures) {
            creatures.forEach((card, position) => {
                creatures[position] = { ...card, movedToActiveThisTurn: false };
            });
        }
    }
}
