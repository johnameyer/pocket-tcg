import { expect } from 'chai';
import { AttackResponseMessage, EndTurnResponseMessage, PlayCardResponseMessage, RetreatResponseMessage, SelectChoiceResponseMessage } from '../src/messages/response/index.js';
import { ResponseMessage } from '../src/messages/response-message.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository, mockRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    creatures: { 'basic-creature': mockRepository.getCreature('basic-creature') },
    items: {
        'draw-choice': {
            templateId: 'draw-choice',
            name: 'Draw Choice',
            effects: [{
                type: 'choice-delegation',
                choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Draw', value: 'Draw' }, { name: 'Skip', value: 'Skip' }] },
                options: [{ name: 'Draw', effects: [{ type: 'draw', amount: { type: 'constant', value: 1 }}] }, { name: 'Skip', effects: [] }],
            }],
        },
    },
});

const setup = StateBuilder.combine(
    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
    StateBuilder.withCreatures(1, 'basic-creature'),
    StateBuilder.withEnergy('basic-creature-0', { fire: 3 }),
    StateBuilder.withHand(0, [{ templateId: 'draw-choice', type: 'item' }, { templateId: 'basic-creature' }]),
    StateBuilder.withDeck(0, Array(5).fill({ templateId: 'basic-creature' })),
);

describe('Turn actions while a selection is pending', () => {
    const actions: Array<[ string, () => ResponseMessage ]> = [
        [ 'attack', () => new AttackResponseMessage(0) ],
        [ 'retreat', () => new RetreatResponseMessage(0) ],
        [ 'end the turn', () => new EndTurnResponseMessage() ],
        [ 'play a card', () => new PlayCardResponseMessage('basic-creature', 'creature') ],
    ];

    for (const [ name, action ] of actions) {
        it(`does not ${name} before the choice is made`, () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('draw-choice', 'item'), action() ],
                customRepository: repository,
                stateCustomizer: setup,
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
            expect(state.field.creatures[0]).to.have.length(2);
            expect(state.field.creatures[0][0].fieldInstanceId).to.equal('basic-creature-0');
            expect(state.hand[0]).to.have.length(1);
            expect(state.turnState.shouldEndTurn).to.equal(false);
        });
    }

    it('still resolves the choice after an early action is ignored', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('draw-choice', 'item'), new AttackResponseMessage(0), new SelectChoiceResponseMessage([ 'Draw' ]) ],
            customRepository: repository,
            stateCustomizer: setup,
        });

        expect(state.hand[0]).to.have.length(2);
        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });
});
