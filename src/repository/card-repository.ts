import { getCreatureTypes } from '../utils/creature-utils.js';
import { CreatureData, SupporterData, ItemData, ToolData, StadiumData } from './card-types.js';

/**
 * The creature a Fossil item is while it is in play: a Colorless Basic with no attacks, no weakness, that cannot
 * retreat and that its player may discard from play at any time during their turn (a manual ability, so it
 * leaves through the same removal path as any other card leaving the field).
 */
function fossilAsCreature(item: ItemData & { fossil: NonNullable<ItemData['fossil']> }): CreatureData {
    return {
        templateId: item.templateId,
        name: item.name,
        maxHp: item.fossil.maxHp,
        type: 'colorless',
        retreatCost: 0,
        cannotRetreat: true,
        attacks: [],
        ability: {
            name: 'Discard from play',
            description: 'Discard this card from play.',
            trigger: { type: 'manual', unlimited: true },
            effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'self', position: 'source' }, destination: 'discard' }],
        },
    };
}

export class CardRepository {
    /** Every card that can be on the field as a creature: the declared creatures and the Fossil items, which play as creatures */
    private fieldCreatureData: Record<string, CreatureData> = {};

    private creatureNameMap: Record<string, CreatureData> = {};

    private evolutionsOfMap: Record<string, string[]> = {};

    private typeMap: Record<string, string[]> = {};
    
    constructor(
        private creatureData: Record<string, CreatureData> = {},
        private supporterData: Record<string, SupporterData> = {},
        private itemData: Record<string, ItemData> = {},
        private fieldCardToolData: Record<string, ToolData> = {},
        private stadiumData: Record<string, StadiumData> = {},
    ) {
        this.fieldCreatureData = { ...creatureData };
        for (const [ templateId, item ] of Object.entries(itemData)) {
            if (item.fossil) {
                this.fieldCreatureData[templateId] = fossilAsCreature({ ...item, fossil: item.fossil });
            }
        }

        // Build name-to-creature map at instantiation time for efficient lookups
        for (const creature of Object.values(this.fieldCreatureData)) {
            // Store first occurrence of each name (multiple creatures may share the same name)
            if (!(creature.name in this.creatureNameMap)) {
                this.creatureNameMap[creature.name] = creature;
            }
        }
        
        // Build reverse evolution map: creatureName -> [IDs that evolve from it]
        for (const [ templateId, creature ] of Object.entries(this.fieldCreatureData)) {
            if (creature.previousStageName) {
                if (!(creature.previousStageName in this.evolutionsOfMap)) {
                    this.evolutionsOfMap[creature.previousStageName] = [];
                }
                this.evolutionsOfMap[creature.previousStageName].push(templateId);
            }
        }
        
        // Build type map: creatureType -> [IDs of that type]
        for (const [ templateId, creature ] of Object.entries(this.fieldCreatureData)) {
            for (const type of getCreatureTypes(creature)) {
                if (!(type in this.typeMap)) {
                    this.typeMap[type] = [];
                }
                this.typeMap[type].push(templateId);
            }
        }
    }

    public getCreature(templateId: string): CreatureData {
        const fieldCard = this.fieldCreatureData[templateId];
        if (!fieldCard) {
            throw new Error(`FieldCard not found: ${templateId}`);
        }
        return fieldCard;
    }
    
    /**
     * The ids of the creature cards (not the Fossil items, which are in `getAllItemIds`).
     */
    public getAllCreatureIds(): string[] {
        return Object.keys(this.creatureData);
    }
    
    /**
     * Get a creature by its name.
     * This is used for evolution chain validation where evolvesFrom references a creature name.
     * 
     * Note: If multiple creatures share the same name (e.g., different versions with different templateIds),
     * this returns the first match. This is acceptable because creatures with the same name should have
     * compatible evolution chains - the evolvesFrom property references the name, not a specific templateId.
     * 
     * @param name The name of the creature to find
     * @returns The first creature data matching the name
     * @throws Error if no creature with that name is found
     */
    public getCreatureByName(name: string): CreatureData {
        const creature = this.creatureNameMap[name];
        if (!creature) {
            throw new Error(`Creature not found with name: ${name}`);
        }
        return creature;
    }
    
    public getSupporter(templateId: string): SupporterData {
        const supporter = this.supporterData[templateId];
        if (!supporter) {
            throw new Error(`Supporter not found: ${templateId}`);
        }
        return supporter;
    }
    
    public getItem(templateId: string): ItemData {
        const item = this.itemData[templateId];
        if (!item) {
            throw new Error(`Item not found: ${templateId}`);
        }
        return item;
    }
    
    public getTool(templateId: string): ToolData {
        const tool = this.fieldCardToolData[templateId];
        if (!tool) {
            throw new Error(`Tool not found: ${templateId}`);
        }
        return tool;
    }
    
    public getStadium(templateId: string): StadiumData {
        const stadium = this.stadiumData[templateId];
        if (!stadium) {
            throw new Error(`Stadium not found: ${templateId}`);
        }
        return stadium;
    }
    
    public getAllSupporterIds(): string[] {
        return Object.keys(this.supporterData);
    }
    
    public getAllItemIds(): string[] {
        return Object.keys(this.itemData);
    }
    
    public getAllToolIds(): string[] {
        return Object.keys(this.fieldCardToolData);
    }
    
    public getAllStadiumIds(): string[] {
        return Object.keys(this.stadiumData);
    }
    
    /**
     * Gets a card by ID, trying all card types.
     * 
     * @param id The ID of the card to get
     * @returns The card data and its type
     * @throws Error if the card is not found in any collection
     */
    public getCard(id: string): 
        | { data: CreatureData; type: 'creature' }
        | { data: SupporterData; type: 'supporter' }
        | { data: ItemData; type: 'item' }
        | { data: ToolData; type: 'tool' }
        | { data: StadiumData; type: 'stadium' } {
        // Direct existence checks instead of try/catch cascades through
        // getCreature/getSupporter/etc: those throw on a miss, and for any
        // card that isn't a creature this used to pay full V8 exception cost
        // (stack capture + JIT deopt) up to four times per lookup - a real
        // hot path, since this runs on every card resolved during ISMCTS
        // state reconstruction. Behavior (return shape, final "not found"
        // error) is unchanged.
        if (id in this.creatureData) {
            return { data: this.creatureData[id], type: 'creature' };
        }
        if (id in this.supporterData) {
            return { data: this.supporterData[id], type: 'supporter' };
        }
        if (id in this.itemData) {
            return { data: this.itemData[id], type: 'item' };
        }
        if (id in this.fieldCardToolData) {
            return { data: this.fieldCardToolData[id], type: 'tool' };
        }
        if (id in this.stadiumData) {
            return { data: this.stadiumData[id], type: 'stadium' };
        }
        throw new Error(`Card not found: ${id}`);
    }
    
    /**
     * Determines the evolution stage of a FieldCard.
     * 
     * @param fieldCardId The ID of the FieldCard to check
     * @returns 0 for Basic, 1 for Stage 1, 2 for Stage 2, or -1 if not found
     */
    public getEvolutionStage(fieldCardId: string): number {
        try {
            const fieldCard = this.getCreature(fieldCardId);
            
            // Basic FieldCard have no evolvesFrom property
            if (!fieldCard.previousStageName) {
                return 0; // Basic FieldCard
            }
            
            /*
             * Check if the FieldCard it evolves from is also an evolution FieldCard
             * evolvesFrom is now a creature name, not a templateId
             */
            try {
                const preFieldCard = this.getCreatureByName(fieldCard.previousStageName);
                if (!preFieldCard.previousStageName) {
                    return 1; // Stage 1 FieldCard (evolves from Basic)
                } 
                return 2; // Stage 2 FieldCard (evolves from Stage 1)
                
            } catch (error) {
                // If we can't find the pre-evolution, assume it's a Stage 1
                return 1;
            }
        } catch (error) {
            return -1; // FieldCard not found
        }
    }
    
    /**
     * Gets all creature IDs that evolve from a given creature name.
     * Uses O(1) lookup via pre-built index.
     * 
     * @param creatureName The name of the creature to get evolutions for
     * @returns Array of creature IDs that evolve from this creature
     */
    public getEvolutionsOf(creatureName: string): string[] {
        return this.evolutionsOfMap[creatureName] || [];
    }
    
    /**
     * Gets all creature IDs of a specific type.
     * Uses O(1) lookup via pre-built index.
     * 
     * @param type The creature type to filter by
     * @returns Array of creature IDs of that type
     */
    public getCreaturesOfType(type: string): string[] {
        return this.typeMap[type] || [];
    }
}
