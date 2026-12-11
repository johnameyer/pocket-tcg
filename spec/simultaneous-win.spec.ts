import { expect } from 'chai';
import { ControllerState, Message } from '@cards-ts/core';
import { Controllers } from '../src/controllers/controllers.js';
import { gameFactory } from '../src/game-factory.js';
import { GameSetup } from '../src/game-setup.js';
import { EndTurnResponseMessage } from '../src/messages/response/index.js';
import { createTestPlayersWithDifferentHandlers } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { mockRepository } from './mock-repository.js';

/** Ends the turn with both active creatures about to be knocked out by poison */
function finishByPoison(customizer: (state: ControllerState<Controllers>) => void): { completed: boolean; messages: string[] } {
    const messages: string[] = [];
    const record = (_: unknown, __: unknown, message: Message) => {
        messages.push(message.components.map(String).join(' '));
    };
    let ended = false;
    const players = createTestPlayersWithDifferentHandlers(
        (_, responses) => {
            if (!ended) {
                ended = true;
                responses.push(new EndTurnResponseMessage());
            }
        },
        () => {},
        record as unknown as Parameters<typeof createTestPlayersWithDifferentHandlers>[2],
    );
    const initialState = StateBuilder.createActionPhaseState(StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withDamage('basic-creature-0', 50),
        StateBuilder.withDamage('basic-creature-1', 50),
        StateBuilder.withStatusEffect(0, 'poison'),
        StateBuilder.withStatusEffect(1, 'poison'),
        customizer,
    ))!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Driver state parameter is untyped for tests
    const driver = gameFactory(mockRepository).getGameDriver(players, new GameSetup().getDefaultParams(), [ 'One', 'Two' ], initialState as any);

    driver.resume();
    for (let step = 0; step < 4 && !driver.getState().completed; step++) {
        driver.handleSyncResponses();
        driver.resume();
    }
    return { completed: !!driver.getState().completed, messages };
}

describe('Both players meeting a win condition at once', () => {
    it('is a draw when neither player has a creature left', () => {
        const { completed, messages } = finishByPoison(() => {});

        expect(completed).to.equal(true);
        expect(messages).to.include('Tie - Both players met a win condition');
    });

    it('is still a win when only one player meets a condition', () => {
        const { messages } = finishByPoison(StateBuilder.withDamage('basic-creature-0', 0));

        expect(messages).to.include('Player 1 won');
    });
});
