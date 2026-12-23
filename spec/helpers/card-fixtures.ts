import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../../src/controllers/controllers.js';
import { GameCard } from '../../src/controllers/card-types.js';
import { CreatureAbility, CreatureData, ItemData } from '../../src/repository/card-types.js';
import { ModifierEffect } from '../../src/repository/effect-types.js';

/**
 * Builders for the card data and card references that specs declare over and over.
 *
 * They only fill in the parts a spec does not care about, so a spec reads as the few properties that matter to it.
 * A spec that needs a particular value for a default passes it as an override.
 */

/** Shorthand for a passive that lasts as long as the card is in play. */
export const whileInPlay = { type: 'while-in-play' } as const;

/** Shorthand for a constant effect value. */
export const constant = (value: number) => ({ type: 'constant', value }) as const;

/** 'poison-attacker' -> 'Poison Attacker', so a card does not need its display name spelled out. */
const toDisplayName = (templateId: string) => templateId.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

/**
 * A creature with one cost-free attack, overridable property by property.
 * The name defaults to the display form of the template id.
 */
export const testCreature = (templateId: string, overrides: Partial<CreatureData> = {}): CreatureData => ({
    templateId,
    name: toDisplayName(templateId),
    maxHp: 100,
    type: 'colorless',
    weakness: 'lightning',
    retreatCost: 1,
    attacks: [{ name: 'Bump', damage: 10, energyRequirements: [] }],
    ...overrides,
});

/** An ability that is always on and applies a single modifier. */
export const passiveAbility = (name: string, modifier: ModifierEffect): CreatureAbility => ({
    name,
    trigger: { type: 'passive' },
    effects: [{ type: 'passive', modifier }],
});

/** An item whose only effect is a passive modifier. */
export const passiveItem = (templateId: string, modifier: ModifierEffect, name = toDisplayName(templateId)): ItemData => ({
    templateId,
    name,
    effects: [{ type: 'passive', modifier }],
});

/** References to cards in a hand, deck or discard pile, as `StateBuilder.withHand` and the like take them. */
const cardOfType = <Type extends GameCard['type']>(type: Type) => (templateId: string) => ({ templateId, type });
export const creatureCard = cardOfType('creature');
export const supporterCard = cardOfType('supporter');
export const itemCard = cardOfType('item');
export const toolCard = cardOfType('tool');
export const stadiumCard = cardOfType('stadium');

/** The damage on the creature at a position (the active, by default) of a player. */
export const damageOn = (state: ControllerState<Controllers>, playerId: number, fieldIndex = 0) => state.field.creatures[playerId][fieldIndex].damageTaken;

/** The status effects currently on a player's active creature. */
export const statusEffectsOf = (state: ControllerState<Controllers>, playerId: number) => state.statusEffects.activeStatusEffects[playerId];
