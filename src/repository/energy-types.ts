/**
 * Represents the different types of energy that can be attached to creature.
 */
export type AttachableEnergyType = 'fire' | 'water' | 'grass' | 'lightning' | 'psychic' | 'fighting' | 'darkness' | 'metal';

/**
 * Represents energy requirement types (includes colorless for costs)
 */
export type EnergyRequirementType = AttachableEnergyType | 'colorless';

/**
 * Represents the type of a creature: every energy requirement type, plus dragon, which a creature
 * can be but which has no energy of its own.
 */
export type CreatureType = EnergyRequirementType | 'dragon';

