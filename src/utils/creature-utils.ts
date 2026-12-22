import type { CardRepository } from '../repository/card-repository.js';
import type { CreatureData } from '../repository/card-types.js';
import type { CreatureType } from '../repository/energy-types.js';

/**
 * Basic creatures don't evolve from another, and are the only ones that can be put into play directly.
 * A function rather than a repository method, so repositories built by another copy of this package still work.
 */
export const isBasicCreature = (cardRepository: CardRepository, templateId: string): boolean => !cardRepository.getCreature(templateId).previousStageName;

/**
 * Every type of a creature, whether its data names one type or several; the one way to read a creature's type.
 * Repeated types are listed once.
 */
export const getCreatureTypes = (creatureData: CreatureData): CreatureType[] => [ ...new Set([ creatureData.type ].flat()) ];
