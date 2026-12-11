import { ResponseQueue } from '@cards-ts/core';
import { expect } from 'chai';
import { gameFactory } from '../src/index.js';
import { DefaultBotHandler } from '../src/handlers/default-bot-handler.js';
import { ResponseMessage } from '../src/messages/response-message.js';
import { SetupCompleteResponseMessage } from '../src/messages/response/index.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { mockRepository } from './mock-repository.js';
import { HandlerDataBuilder } from './helpers/handler-data-builder.js';

const hand = [
    { templateId: 'evolution-creature', type: 'creature' as const },
    { templateId: 'basic-creature', type: 'creature' as const },
];

describe('Setup places only basic creatures', () => {
    for (const [ name, message ] of [
        [ 'active', new SetupCompleteResponseMessage('evolution-creature', []) ],
        [ 'bench', new SetupCompleteResponseMessage('basic-creature', [ 'evolution-creature' ]) ],
    ] as const) {
        it(`does not put an evolved card on the ${name} when asked to`, () => {
            // Five cards, so the whole deck is the opening hand
            const deck = [ 'basic-creature', 'evolution-creature', 'evolution-creature', 'evolution-creature', 'evolution-creature' ];
            const factory = gameFactory(mockRepository);
            const handlers = Array.from({ length: 2 }, () => factory.getDefaultBotHandlerChain());
            const driver = factory.getGameDriver(handlers, { initialDecks: [ deck, deck ], maxHandSize: 10, maxTurns: 30 }, [ 'First', 'Second' ]);

            driver.resume();
            driver.handleEvent(0, message, undefined);
            const state = driver.getState();

            expect(state.field.creatures[0].map(getCurrentTemplateId)).to.deep.equal([ 'basic-creature' ]);
            expect(state.hand[0].map(card => card.templateId)).to.deep.equal(Array(4).fill('evolution-creature'));
        });
    }

    it('has the bot choose only basic creatures', () => {
        const queue = new ResponseQueue<ResponseMessage>();
        new DefaultBotHandler(mockRepository).handleSetup(
            HandlerDataBuilder.default(HandlerDataBuilder.withHand(hand)),
            queue.for(0),
        );

        expect([ ...queue ].map(([ _, [ message ]]) => message)).to.deep.equal([ new SetupCompleteResponseMessage('basic-creature', []) ]);
    });
});
