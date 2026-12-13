import { registerPassiveAbility } from '../passive-ability.js';
import { Controllers } from '../../controllers/controllers.js';
import { PullToBenchEffect } from '../../repository/effect-types.js';
import { EffectContext } from '../effect-context.js';
import { AbstractEffectHandler, ResolutionRequirement } from '../interfaces/effect-handler-interface.js';
import { HandlerData } from '../../game-handler.js';
import { CardTargetResolver } from '../target-resolvers/card-target-resolver.js';
import { removeCardFromZone } from '../card-zones.js';
import { MAX_FIELD_SIZE } from '../../controllers/field-controller.js';

export class PullToBenchEffectHandler extends AbstractEffectHandler<PullToBenchEffect> {
    getResolutionRequirements(effect: PullToBenchEffect): ResolutionRequirement[] {
        return [{ targetProperty: 'source', target: effect.source, required: true }];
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
            .some(playerId => (handlerData.field.creatures[playerId]?.length ?? 0) < MAX_FIELD_SIZE);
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
