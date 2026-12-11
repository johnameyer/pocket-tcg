import { expect } from 'chai';
import { ControllerState, Message } from '@cards-ts/core';
import { Controllers } from '../src/controllers/controllers.js';
import { gameFactory } from '../src/game-factory.js';
import { GameSetup } from '../src/game-setup.js';
import { AttackResponseMessage, SelectActiveCardResponseMessage } from '../src/messages/response/index.js';
import { ResponseMessage } from '../src/messages/response-message.js';
import { createTestPlayersWithDifferentHandlers } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { mockRepository } from './mock-repository.js';

/** Plays one response for each player and returns the text of every message sent to them */
function messagesFrom(
    customizer: (state: ControllerState<Controllers>) => void,
    first: ResponseMessage,
    second?: ResponseMessage,
): string[] {
    const received: string[] = [];
    const record = (_: unknown, __: unknown, message: Message) => {
        received.push(message.components.map(String).join(' '));
    };
    const queued = [[ first ], second ? [ second ] : [] ];
    const handler = (position: number) => (_: unknown, responses: { push(message: ResponseMessage): void }) => {
        const response = queued[position].shift();
        if (response) {
            responses.push(response);
        }
    };
    const players = createTestPlayersWithDifferentHandlers(handler(0), handler(1), record as unknown as Parameters<typeof createTestPlayersWithDifferentHandlers>[2]);
    const initialState = StateBuilder.createActionPhaseState(customizer)!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Driver state parameter is untyped for tests
    const driver = gameFactory(mockRepository).getGameDriver(players, new GameSetup().getDefaultParams(), [ 'One', 'Two' ], initialState as any);

    driver.resume();
    for (let step = 0; step < 4; step++) {
        driver.handleSyncResponses();
        driver.resume();
    }
    return received;
}

describe('Game messages name cards', () => {
    const attacking = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'high-hp-creature'),
        StateBuilder.withEnergy('basic-creature-0', { fire: 3 }),
    );

    it('names the attacker, the target and its remaining HP', () => {
        const messages = messagesFrom(attacking, new AttackResponseMessage(0));

        expect(messages).to.include('Basic Creature used Basic Attack for 20 damage! High HP Creature has 160 HP remaining.');
    });

    it('names the creature sent out after a knockout', () => {
        const messages = messagesFrom(
            StateBuilder.combine(
                attacking,
                StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withDamage('basic-creature-1', 50),
            ),
            new AttackResponseMessage(0),
            new SelectActiveCardResponseMessage(0),
        );

        expect(messages).to.include('Player 2 sent out High HP Creature!');
    });

    it('names a creature that hurts itself in confusion', () => {
        const random = Math.random;
        Math.random = () => 0;
        try {
            const messages = messagesFrom(
                StateBuilder.combine(attacking, StateBuilder.withStatusEffect(0, 'confusion')),
                new AttackResponseMessage(0),
            );

            expect(messages).to.include('Basic Creature is confused and hurt itself in its confusion!');
        } finally {
            Math.random = random;
        }
    });
});
