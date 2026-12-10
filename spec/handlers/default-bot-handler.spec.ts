import { expect } from 'chai';
import { HandlerDataBuilder } from '../helpers/handler-data-builder.js';
import { HandlerData } from '../../src/game-handler.js';
import { DefaultBotHandler } from '../../src/handlers/default-bot-handler.js';
import { ResponseMessage } from '../../src/messages/response-message.js';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { StatusEffectType } from '../../src/controllers/status-effect-controller.js';
import { mockRepository } from '../mock-repository.js';

function withAttachedEnergy(instanceId: string, fire: number) {
    return (data: HandlerData) => {
        data.energy.attachedEnergyByInstance[instanceId] = {
            grass: 0, fire, water: 0, lightning: 0, psychic: 0, fighting: 0, darkness: 0, metal: 0,
        };
    };
}

function collectPushed(): { queue: { push: (m: ResponseMessage) => void }; pushed: ResponseMessage[] } {
    const pushed: ResponseMessage[] = [];
    return { queue: { push: (m: ResponseMessage) => pushed.push(m) }, pushed };
}

/*
 * Regression coverage for a real bug found via lambda-simulator: the "default"
 * bot strategy decided whether to attack purely from energy requirements,
 * never checking sleep/paralysis - so it kept attacking every turn regardless,
 * contributing to genuine infinite-stall game timeouts.
 */
describe('DefaultBotHandler respects sleep/paralysis', () => {
    it('does not attack while asleep and falls through to ending the turn', () => {
        const handlerData = HandlerDataBuilder.default(
            HandlerDataBuilder.withCurrentPlayer(0),
            HandlerDataBuilder.withCreatures(0, 'basic-creature'),
            HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            withAttachedEnergy('basic-creature-0', 1),
            HandlerDataBuilder.withStatusEffects(0, [{ type: StatusEffectType.ASLEEP, appliedTurn: 1 }]),
        );

        const handler = new DefaultBotHandler(mockRepository);
        const { queue, pushed } = collectPushed();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for HandlerResponsesQueue
        handler.handleAction(handlerData, queue as any);

        expect(pushed).to.have.length(1);
        expect(pushed[0]).to.not.be.instanceOf(AttackResponseMessage);
        expect(pushed[0]).to.be.instanceOf(EndTurnResponseMessage);
    });

    it('does not attack while paralyzed and falls through to ending the turn', () => {
        const handlerData = HandlerDataBuilder.default(
            HandlerDataBuilder.withCurrentPlayer(0),
            HandlerDataBuilder.withCreatures(0, 'basic-creature'),
            HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            withAttachedEnergy('basic-creature-0', 1),
            HandlerDataBuilder.withStatusEffects(0, [{ type: StatusEffectType.PARALYZED, appliedTurn: 1 }]),
        );

        const handler = new DefaultBotHandler(mockRepository);
        const { queue, pushed } = collectPushed();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for HandlerResponsesQueue
        handler.handleAction(handlerData, queue as any);

        expect(pushed).to.have.length(1);
        expect(pushed[0]).to.not.be.instanceOf(AttackResponseMessage);
        expect(pushed[0]).to.be.instanceOf(EndTurnResponseMessage);
    });

    it('still attacks with the same energy once no status effect is active (sanity baseline)', () => {
        const handlerData = HandlerDataBuilder.default(
            HandlerDataBuilder.withCurrentPlayer(0),
            HandlerDataBuilder.withCreatures(0, 'basic-creature'),
            HandlerDataBuilder.withCreatures(1, 'basic-creature'),
            withAttachedEnergy('basic-creature-0', 1),
        );

        const handler = new DefaultBotHandler(mockRepository);
        const { queue, pushed } = collectPushed();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for HandlerResponsesQueue
        handler.handleAction(handlerData, queue as any);

        expect(pushed).to.have.length(1);
        expect(pushed[0]).to.be.instanceOf(AttackResponseMessage);
    });
});
