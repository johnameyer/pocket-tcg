import type { CardRepository } from '../repository/card-repository.js';

/**
 * Basic creatures don't evolve from another, and are the only ones that can be put into play directly.
 * A function rather than a repository method, so repositories built by another copy of this package still work.
 */
export const isBasicCreature = (cardRepository: CardRepository, templateId: string): boolean => !cardRepository.getCreature(templateId).previousStageName;
