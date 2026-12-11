import { expect } from 'chai';
import { PlayCardResponseMessage, SelectChoiceResponseMessage, SelectTargetResponseMessage } from '../src/messages/response/index.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    supporters: {
        'forced-switch': {
            templateId: 'forced-switch',
            name: 'Forced Switch',
            effects: [{
                type: 'switch',
                target: { type: 'fixed', player: 'opponent', position: 'active' },
                switchWith: { type: 'single-choice', chooser: 'opponent', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
            }],
        },
        'their-choice': {
            templateId: 'their-choice',
            name: 'Their Choice',
            effects: [{
                type: 'choice-delegation',
                choice: { type: 'single-choice', chooser: 'opponent', choices: [{ name: 'One', value: 'One' }, { name: 'Two', value: 'Two' }] },
                options: [
                    { name: 'One', effects: [{ type: 'draw', amount: { type: 'constant', value: 1 }}] },
                    { name: 'Two', effects: [{ type: 'draw', amount: { type: 'constant', value: 2 }}] },
                ],
            }],
        },
    },
});

const setup = (card: string) => StateBuilder.combine(
    StateBuilder.withCreatures(0, 'basic-creature'),
    StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature', 'tank-creature' ]),
    StateBuilder.withHand(0, [{ templateId: card, type: 'supporter' }]),
    StateBuilder.withDeck(0, Array(5).fill({ templateId: 'basic-creature' })),
);

describe('Selections go to the chooser', () => {
    it('asks the opponent which creature to switch in', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('forced-switch', 'supporter') ],
            customRepository: repository,
            stateCustomizer: setup('forced-switch'),
        });
        const { state: chosen } = runTestGame({
            actions: [ new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 2 }]) ],
            customRepository: repository,
            resumeFrom: state,
            playerPosition: 1,
        });

        expect(getCurrentTemplateId(chosen.field.creatures[1][0])).to.equal('tank-creature');
    });

    it('asks the opponent to make a choice that is theirs', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('their-choice', 'supporter') ],
            customRepository: repository,
            stateCustomizer: setup('their-choice'),
        });
        const { state: chosen } = runTestGame({
            actions: [ new SelectChoiceResponseMessage([ 'Two' ]) ],
            customRepository: repository,
            resumeFrom: state,
            playerPosition: 1,
        });

        expect(chosen.hand[0]).to.have.length(2);
    });
});
