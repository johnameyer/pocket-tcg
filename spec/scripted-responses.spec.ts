import { expect } from 'chai';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { ResponseMessage } from '../src/messages/response-message.js';
import { ResponseSubmitter, ScriptedResponses, expectRejected } from '../src/testing/scripted-responses.js';

/** A driver that rejects every response with the given validation error (or accepts it when undefined) */
const driverRejectingWith = (error: string | undefined): ResponseSubmitter => ({
    getValidationError: () => error,
    handleEvent: () => error === undefined,
});

const submitNext = (script: ScriptedResponses, driver: ResponseSubmitter) => script.submit(driver, 0, script.next() as ResponseMessage);

describe('Scripted responses', () => {
    it('accepts a rejection with the expected reason', () => {
        const script = new ScriptedResponses([ expectRejected(new EndTurnResponseMessage(), 'Not allowed to respond') ]);

        expect(() => submitNext(script, driverRejectingWith('Not allowed to respond'))).not.to.throw();
        expect(() => script.assertConsumed('end of script')).not.to.throw();
    });

    it('fails a rejection with a different reason, naming both reasons', () => {
        const script = new ScriptedResponses([ expectRejected(new EndTurnResponseMessage(), 'Not allowed to respond') ]);

        expect(() => submitNext(script, driverRejectingWith('Card not in hand'))).to.throw(/'Not allowed to respond'.*'Card not in hand'/);
    });

    it('requires the reason to match exactly', () => {
        const script = new ScriptedResponses([ expectRejected(new EndTurnResponseMessage(), 'Not allowed') ]);

        expect(() => submitNext(script, driverRejectingWith('Not allowed to respond'))).to.throw(/was expected to be rejected with/);
    });

    it('accepts any rejection when no reason is given', () => {
        const script = new ScriptedResponses([ expectRejected(new EndTurnResponseMessage()) ]);

        expect(() => submitNext(script, driverRejectingWith('Card not in hand'))).not.to.throw();
    });

    it('fails an expected rejection that is accepted', () => {
        const script = new ScriptedResponses([ expectRejected(new EndTurnResponseMessage(), 'Not allowed to respond') ]);

        expect(() => submitNext(script, driverRejectingWith(undefined))).to.throw(/was expected to be rejected but was accepted/);
    });
});
