import { Controllers } from '../controllers/controllers.js';
import { Effect } from '../repository/effect-types.js';
import { Trigger, TurnScope } from '../repository/card-types.js';
import {
    DamagedTriggerEffectContext,
    BeforeKnockoutTriggerEffectContext,
    OnAttackTriggerEffectContext,
    EnergyAttachmentTriggerEffectContext,
    EndOfTurnTriggerEffectContext,
    StartOfTurnTriggerEffectContext,
    OnPlayTriggerEffectContext,
    OnCheckupTriggerEffectContext,
    OnRetreatTriggerEffectContext,
} from './effect-context.js';
import { isInRequiredPosition } from './position-gate.js';
import { matchesTurnScope } from './turn-scope.js';

type MatchingEffect<T extends Trigger['type']> = {
    effects: Effect[];
    name: string;
    trigger: Extract<Trigger, { type: T }>;
    sourceInstanceId: string;
    sourceToolInstanceId?: string;
};

type PhaseTriggerType = 'end-of-turn' | 'start-of-turn' | 'on-checkup';

/** A match of one of the phase triggers, all of which are scoped to a turn */
type PhaseMatchingEffect<T extends PhaseTriggerType> = Omit<MatchingEffect<T>, 'trigger'> & {
    trigger: Extract<Extract<Trigger, { turn: TurnScope }>, { type: T }>;
};

/**
 * These methods should only be called from the state machine and event handler
 */
export class TriggerProcessor {
    /**
     * Returns tool and ability sources whose trigger type matches, with the trigger
     * narrowed to the specific variant so callers can access type-specific properties
     * (e.g. turn, filterEvolution) without further narrowing.
     *
     * A source only triggers while its creature is in the source's required position.
     *
     * @param creatureFieldInstanceId The creature's stable field instance id (persists through evolution),
     *   which its tool is attached by and which effects it registers are bound to
     */
    private static getMatchingEffects<T extends Trigger['type']>(
        controllers: Controllers,
        playerId: number,
        creatureFieldInstanceId: string,
        creatureCardId: string,
        triggerType: T,
    ): MatchingEffect<T>[] {
        const matches: MatchingEffect<T>[] = [];
        const fieldIndex = controllers.field.getCards(playerId).findIndex((_, index) => controllers.field.getFieldInstanceId(playerId, index) === creatureFieldInstanceId);

        const tool = controllers.tools.getAttachedTool(creatureFieldInstanceId);
        if (tool) {
            const toolData = controllers.cardRepository.getTool(tool.templateId);
            if (toolData?.effects?.length && toolData.trigger && toolData.trigger.type === triggerType && isInRequiredPosition(toolData, fieldIndex)) {
                matches.push({
                    trigger: toolData.trigger as Extract<Trigger, { type: T }>,
                    effects: toolData.effects,
                    name: toolData.name,
                    sourceInstanceId: creatureFieldInstanceId,
                    sourceToolInstanceId: tool.instanceId,
                });
            }
        }

        const creatureData = controllers.cardRepository.getCreature(creatureCardId);
        if (creatureData?.ability?.effects?.length && creatureData.ability.trigger?.type === triggerType && isInRequiredPosition(creatureData.ability, fieldIndex)) {
            matches.push({
                trigger: creatureData.ability.trigger as Extract<Trigger, { type: T }>,
                effects: creatureData.ability.effects,
                name: `${creatureData.name}'s ${creatureData.ability.name}`,
                sourceInstanceId: creatureFieldInstanceId,
            });
        }

        return matches;
    }

    /**
     * Returns the matching tool and ability sources of every creature on a player's field.
     */
    private static getFieldMatchingEffects<T extends Trigger['type']>(
        controllers: Controllers,
        playerId: number,
        triggerType: T,
    ): MatchingEffect<T>[] {
        return controllers.field.getCards(playerId).flatMap((card, fieldIndex) => this.getMatchingEffects(
            controllers, playerId, controllers.field.getFieldInstanceId(playerId, fieldIndex)!, card.templateId, triggerType,
        ));
    }

    /**
     * Returns the active stadium's effects if its trigger matches and applies to the current turn
     * (a stadium belongs to the player who played it).
     */
    private static getMatchingStadiumEffects<T extends PhaseTriggerType>(
        controllers: Controllers,
        triggerType: T,
    ): PhaseMatchingEffect<T>[] {
        const activeStadium = controllers.stadium.getActiveStadium();
        if (!activeStadium) {
            return [];
        }
        const stadiumData = controllers.cardRepository.getStadium(activeStadium.templateId);
        if (!stadiumData?.effects?.length || stadiumData.trigger?.type !== triggerType) {
            return [];
        }
        const trigger = stadiumData.trigger as PhaseMatchingEffect<T>['trigger'];
        if (!matchesTurnScope(trigger.turn, activeStadium.owner, controllers.turn.get())) {
            return [];
        }
        return [{
            trigger,
            effects: stadiumData.effects,
            name: stadiumData.name,
            sourceInstanceId: activeStadium.instanceId,
        }];
    }

    /**
     * Returns the matching sources of every creature on the field of each player whose trigger applies to the
     * current turn, the turn player's first.
     */
    private static getTurnScopedFieldMatchingEffects<T extends PhaseTriggerType>(
        controllers: Controllers,
        triggerType: T,
    ): (PhaseMatchingEffect<T> & { playerId: number })[] {
        const turnPlayer = controllers.turn.get();
        const playerCount = controllers.players.count;
        return Array.from({ length: playerCount }, (_, offset) => (turnPlayer + offset) % playerCount)
            .flatMap(playerId => (this.getFieldMatchingEffects(controllers, playerId, triggerType) as PhaseMatchingEffect<T>[])
                .filter(({ trigger }) => matchesTurnScope(trigger.turn, playerId, turnPlayer))
                .map(match => ({ ...match, playerId })));
    }

    static processWhenDamaged(
        controllers: Controllers,
        playerId: number,
        creatureFieldInstanceId: string,
        creatureCardId: string,
        damageAmount: number,
        attackerInstanceId?: string,
        attackerPlayerId?: number,
    ): void {
        for (const { effects, name, sourceInstanceId, sourceToolInstanceId } of this.getMatchingEffects(controllers, playerId, creatureFieldInstanceId, creatureCardId, 'damaged')) {
            const context: DamagedTriggerEffectContext = { type: 'damaged-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId, damage: damageAmount, attackerInstanceId, attackerPlayerId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processEnergyAttachment(
        controllers: Controllers,
        triggerTargetPlayerId: number,
        triggerTargetInstanceId: string,
        energyType: string,
    ): void {
        for (let playerId = 0; playerId < controllers.players.count; playerId++) {
            const fieldCards = controllers.field.getCards(playerId);
            for (const [ fieldIndex, card ] of fieldCards.entries()) {
                const fieldInstanceId = controllers.field.getFieldInstanceId(playerId, fieldIndex)!;
                for (const { effects, name, trigger, sourceInstanceId, sourceToolInstanceId } of this.getMatchingEffects(controllers, playerId, fieldInstanceId, card.templateId, 'energy-attachment')) {
                    if (trigger.energyType && trigger.energyType !== energyType) {
                        continue;
                    }
                    const context: EnergyAttachmentTriggerEffectContext = { type: 'energy-attachment-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId, energyType, triggerTargetInstanceId, triggerTargetPlayerId };
                    controllers.effects.pushPendingEffect(effects, context);
                }
            }
        }
    }

    static processEndOfTurn(
        controllers: Controllers,
    ): void {
        const currentPlayer = controllers.turn.get();
        for (const { effects, name, trigger, playerId, sourceInstanceId, sourceToolInstanceId } of this.getTurnScopedFieldMatchingEffects(controllers, 'end-of-turn')) {
            if (trigger.firstTurnOnly && !controllers.turnCounter.isFirstTurnOf(playerId, currentPlayer)) {
                continue;
            }
            const context: EndOfTurnTriggerEffectContext = { type: 'end-of-turn-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
        for (const { effects, name, sourceInstanceId } of this.getMatchingStadiumEffects(controllers, 'end-of-turn')) {
            const context: EndOfTurnTriggerEffectContext = { type: 'end-of-turn-trigger', sourcePlayer: currentPlayer, effectName: name, sourceInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processStartOfTurn(
        controllers: Controllers,
    ): void {
        const currentPlayer = controllers.turn.get();
        for (const { effects, name, playerId, sourceInstanceId, sourceToolInstanceId } of this.getTurnScopedFieldMatchingEffects(controllers, 'start-of-turn')) {
            const context: StartOfTurnTriggerEffectContext = { type: 'start-of-turn-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
        for (const { effects, name, sourceInstanceId } of this.getMatchingStadiumEffects(controllers, 'start-of-turn')) {
            const context: StartOfTurnTriggerEffectContext = { type: 'start-of-turn-trigger', sourcePlayer: currentPlayer, effectName: name, sourceInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processOnPlay(
        controllers: Controllers,
        playerId: number,
        creatureFieldInstanceId: string,
        creatureCardId: string,
        isEvolution: boolean,
    ): void {
        for (const { effects, name, trigger, sourceInstanceId, sourceToolInstanceId } of this.getMatchingEffects(controllers, playerId, creatureFieldInstanceId, creatureCardId, 'on-play')) {
            if (trigger.filterEvolution && isEvolution) {
                continue;
            }
            const context: OnPlayTriggerEffectContext = { type: 'on-play-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processOnAttack(
        controllers: Controllers,
        playerId: number,
        creatureFieldInstanceId: string,
        creatureCardId: string,
        defenderInstanceId: string,
        defenderPlayerId: number,
    ): void {
        for (const { effects, name, sourceInstanceId, sourceToolInstanceId } of this.getMatchingEffects(controllers, playerId, creatureFieldInstanceId, creatureCardId, 'on-attack')) {
            const context: OnAttackTriggerEffectContext = { type: 'on-attack-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId, defenderInstanceId, defenderPlayerId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processBeforeKnockout(
        controllers: Controllers,
        playerId: number,
        creatureFieldInstanceId: string,
        creatureCardId: string,
        attackerInstanceId?: string,
        attackerPlayerId?: number,
    ): void {
        for (const { effects, name, sourceInstanceId, sourceToolInstanceId } of this.getMatchingEffects(controllers, playerId, creatureFieldInstanceId, creatureCardId, 'before-knockout')) {
            const context: BeforeKnockoutTriggerEffectContext = { type: 'before-knockout-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId, attackerInstanceId, attackerPlayerId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processOnCheckup(
        controllers: Controllers,
    ): void {
        const currentPlayer = controllers.turn.get();
        for (const { effects, name, playerId, sourceInstanceId, sourceToolInstanceId } of this.getTurnScopedFieldMatchingEffects(controllers, 'on-checkup')) {
            const context: OnCheckupTriggerEffectContext = { type: 'on-checkup-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
        for (const { effects, name, sourceInstanceId } of this.getMatchingStadiumEffects(controllers, 'on-checkup')) {
            const context: OnCheckupTriggerEffectContext = { type: 'on-checkup-trigger', sourcePlayer: currentPlayer, effectName: name, sourceInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }

    static processOnRetreat(
        controllers: Controllers,
        playerId: number,
        creatureFieldInstanceId: string,
        creatureCardId: string,
    ): void {
        for (const { effects, name, sourceInstanceId, sourceToolInstanceId } of this.getMatchingEffects(controllers, playerId, creatureFieldInstanceId, creatureCardId, 'on-retreat')) {
            const context: OnRetreatTriggerEffectContext = { type: 'on-retreat-trigger', sourcePlayer: playerId, effectName: name, sourceInstanceId, sourceToolInstanceId };
            controllers.effects.pushPendingEffect(effects, context);
        }
    }
}
