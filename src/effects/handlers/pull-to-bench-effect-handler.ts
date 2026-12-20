import { registerPassiveAbility } from '../passive-ability.js';
import { Controllers } from '../../controllers/controllers.js';
import { PullToBenchEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { HandlerData } from '../../game-handler.js';
import { CardTargetResolver } from '../target-resolvers/card-target-resolver.js';
import { removeCardFromZone } from '../card-zones.js';
import { MAX_BENCH_SIZE, fieldHasBenchSpace } from '../../controllers/field-controller.js';
import { EffectValue } from '../../repository/effect-value-types.js';

/**
 * How many more creatures a player's bench can take: the bench holds all but the active creature.
 */
function freeBenchSlots(player: 'self' | 'opponent'): EffectValue {
    return {
        type: 'addition',
        values: [
            { type: 'constant', value: MAX_BENCH_SIZE },
            {
                type: 'multiplication',
                base: { type: 'constant', value: -1 },
                multiplier: { type: 'count', countType: 'field', criteria: { player, position: 'bench' }},
            },
        ],
    };
}

export class PullToBenchEffectHandler extends AbstractEffectHandler<PullToBenchEffect> {
    getResolutionRequirements(effect: PullToBenchEffect): ResolutionRequirement[] {
        const { source } = effect;
        // A choice of a range of creatures can't offer more than there is room for on the bench they go to
        const target = source.type === 'multi-choice' && 'min' in source && source.max === undefined
            ? { ...source, max: freeBenchSlots(source.player) }
            : source;
        return [{ targetProperty: 'source', target, required: true }];
    }

    /**
     * Needs room on a bench the creatures could go to; whether there is anything to place is checked with the source.
     */
    canApply(handlerData: HandlerData, effect: PullToBenchEffect, context: EffectContext): boolean {
        const { source } = effect;
        if (source.type === 'resolved') {
            return true;
        }
        return CardTargetResolver.getZoneOwners(source, context.sourcePlayer)
            .some(playerId => fieldHasBenchSpace(handlerData.field.creatures[playerId]));
    }

    apply(controllers: Controllers, effect: PullToBenchEffect, context: EffectContext): void {
        const source = effect.source;
        if (source.type !== 'resolved') {
            throw new Error(`Expected resolved source, got ${source.type}`);
        }

        for (const { instanceId, playerId } of source.cards) {
            if (!controllers.field.hasBenchSpace(playerId)) {
                // That bench is full; the card stays where it is
                continue;
            }
            const card = removeCardFromZone(controllers, source.location, playerId, instanceId);
            controllers.field.addToBench(playerId, card.templateId, card.instanceId);
            registerPassiveAbility(controllers, playerId, controllers.field.getCards(playerId).length - 1);
        }
    }
}

export const pullToBenchEffectHandler = new PullToBenchEffectHandler();
