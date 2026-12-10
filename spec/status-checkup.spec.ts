import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';

describe('Status recovery during the checkup between turns', () => {
    const opposingActives = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withEnergy('basic-creature-1', { fire: 1 }),
    );

    it('lets a sleeping card wake up after the opponent\'s turn', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage(), new AttackResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                opposingActives,
                StateBuilder.withStatusEffect(1, 'sleep'),
                StateBuilder.withMockedCoinFlips([ true ]),
            ),
        });

        expect(state.field.creatures[0][0].damageTaken).to.equal(20, 'the woken card should have attacked');
    });

    it('lets a burned card recover after the opponent\'s turn', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage(), new EndTurnResponseMessage() ],
            stateCustomizer: StateBuilder.combine(
                opposingActives,
                StateBuilder.withStatusEffect(1, 'burn'),
                StateBuilder.withMockedCoinFlips([ true ]),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'burn damage should only apply at the first checkup');
    });

    it('keeps a card paralyzed through its owner\'s turn', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage(), new AttackResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                opposingActives,
                StateBuilder.withStatusEffect(1, 'paralysis'),
            ),
        });

        expect(state.field.creatures[0][0].damageTaken).to.equal(0, 'the paralyzed card should not have attacked');
    });
});
