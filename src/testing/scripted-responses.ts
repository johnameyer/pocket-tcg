import { Serializable } from '@cards-ts/core';
import { ResponseMessage } from '../messages/response-message.js';

/** A scripted response that the game is expected to reject (e.g. to test validation) */
export type ExpectedRejection = {
    expectRejected: ResponseMessage;
    /** The exact validation error the game must reject the response with, or undefined to accept any rejection reason */
    reason: string | undefined;
};

/** One entry of a scripted game: a response that must be accepted, or one that must be rejected */
export type ScriptedResponse = ResponseMessage | ExpectedRejection;

/**
 * Marks a scripted response as one the game should reject.
 * Scripts fail if a marked response is accepted, just as they fail if an unmarked one is rejected.
 * @param reason the validation error the response must be rejected with, compared by exact string equality
 * against the message from GameDriver.getValidationError (e.g. 'Insufficient energy for attack', or
 * 'Not allowed to respond' when the player cannot respond at all). Scripts fail if the response is rejected for any other reason.
 */
export const expectRejected = (response: ResponseMessage, reason?: string): ExpectedRejection => ({ expectRejected: response, reason });

const isExpectedRejection = (scripted: ScriptedResponse): scripted is ExpectedRejection => 'expectRejected' in scripted;

const messageOf = (scripted: ScriptedResponse): ResponseMessage => isExpectedRejection(scripted) ? scripted.expectRejected : scripted;

/** The parts of the game driver used to submit responses */
export type ResponseSubmitter = {
    getValidationError(position: number, message: ResponseMessage): string | undefined;
    handleEvent(position: number, message: ResponseMessage, data: Record<string, Serializable> | undefined, suppressValidationMessages?: boolean): boolean;
};

/**
 * Feeds a fixed script of responses into a game and fails loudly when the game goes off-script.
 *
 * The event handler deliberately tolerates bad input from real players (rejecting it, or correcting it with a fallback),
 * which would let a test silently continue down a different path than the one it describes.
 * Every scripted response must instead be validated as the script expects, and the whole script must be consumed.
 */
export class ScriptedResponses {
    private cursor = 0;

    private readonly dispatched: Array<{ index: number; scripted: ScriptedResponse }> = [];

    private acceptedCount = 0;

    constructor(private readonly script: readonly ScriptedResponse[]) {}

    /** Number of scripted responses not yet handed out */
    get remaining(): number {
        return this.script.length - this.cursor;
    }

    /** Number of scripted responses the game accepted */
    get accepted(): number {
        return this.acceptedCount;
    }

    /** Hands out the next scripted response, which must then be passed to {@link submit} */
    next(): ResponseMessage | undefined {
        if (this.cursor >= this.script.length) {
            return undefined;
        }
        const index = this.cursor++;
        const scripted = this.script[index];
        this.dispatched.push({ index, scripted });
        return messageOf(scripted);
    }

    /**
     * Submits a response to the game, throwing if it is a scripted response whose validation does not match the script.
     * Responses that were not handed out by {@link next} (e.g. from other handlers) are submitted as normal.
     * @returns whether the game merged the response, as with GameDriver.handleEvent
     */
    submit(driver: ResponseSubmitter, position: number, message: ResponseMessage, data?: Record<string, Serializable>): boolean {
        const dispatchedIndex = this.dispatched.findIndex(entry => messageOf(entry.scripted) === message);
        if (dispatchedIndex === -1) {
            return driver.handleEvent(position, message, data);
        }
        const [{ index, scripted }] = this.dispatched.splice(dispatchedIndex, 1);
        const shouldReject = isExpectedRejection(scripted);
        const error = driver.getValidationError(position, message);
        const describe = `Scripted response #${index} (${message.type}) from player ${position}`;

        if (error !== undefined && !shouldReject) {
            throw new Error(`${describe} was rejected: ${error}. Wrap it in expectRejected(...) if the rejection is intended.`);
        }
        if (error === undefined && shouldReject) {
            throw new Error(`${describe} was expected to be rejected but was accepted`);
        }
        if (error !== undefined && shouldReject && scripted.reason !== undefined && error !== scripted.reason) {
            throw new Error(`${describe} was expected to be rejected with '${scripted.reason}' but was rejected with '${error}'`);
        }

        const merged = driver.handleEvent(position, message, data, shouldReject);
        if (!shouldReject) {
            this.acceptedCount++;
        }
        return merged;
    }

    /**
     * Throws if any scripted response was never submitted to the game
     * @param context description of where the game stopped, included in the error
     */
    assertConsumed(context: string): void {
        const unsubmitted = [ ...this.dispatched.map(entry => entry.index), ...Array.from({ length: this.remaining }, (_, offset) => this.cursor + offset) ];
        if (unsubmitted.length > 0) {
            const first = messageOf(this.script[unsubmitted[0]]);
            throw new Error(`${unsubmitted.length} scripted response(s) were never consumed, starting with #${unsubmitted[0]} (${first.type}); ${context}`);
        }
    }
}
