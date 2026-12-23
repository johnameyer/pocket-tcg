import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { SelectActiveCardResponseMessage } from '../src/messages/response/select-active-card-response-message.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository } from './mock-repository.js';

describe('Status conditions when a card leaves the active spot', () => {
    const testRepository = new MockCardRepository({
        items: {
            'switch-item': {
                templateId: 'switch-item',
                name: 'Switch Item',
                effects: [{
                    type: 'switch',
                    target: { type: 'fixed', player: 'opponent', position: 'active' },
                    switchWith: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
                }],
            },
            'bounce-item': {
                templateId: 'bounce-item',
                name: 'Bounce Item',
                effects: [{
                    type: 'remove-field-card',
                    target: { type: 'fixed', player: 'opponent', position: 'active' },
                    destination: 'hand',
                }],
            },
            'pull-evolution-item': {
                templateId: 'pull-evolution-item',
                name: 'Pull Evolution Item',
                effects: [{
                    type: 'pull-evolution',
                    target: { type: 'fixed', player: 'self', position: 'active' },
                }],
            },
        },
    });

    const poisonedOpponent = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
        StateBuilder.withStatusEffect(1, 'poison'),
    );

    it('does not pass conditions to the replacement after a knockout', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                poisonedOpponent,
                StateBuilder.withDamage('basic-creature-1', 40),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'the replacement should not take poison damage');
    });

    it('does not pass conditions to the card switched in by an effect', () => {
        // The only benched card is switched in without a choice
        const { state } = runTestGame({
            actions: [
                new PlayCardResponseMessage('switch-item', 'item'),
                new EndTurnResponseMessage(),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                poisonedOpponent,
                StateBuilder.withHand(0, [{ templateId: 'switch-item', type: 'item' }]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'the switched in card should not take poison damage');
    });

    it('does not pass conditions to the replacement after an effect removes the active card', () => {
        const { state } = runTestGame({
            // The opponent promotes their bench card when their active card leaves with a bench behind it
            actions: [ new PlayCardResponseMessage('bounce-item', 'item'), new SelectActiveCardResponseMessage(0), new EndTurnResponseMessage() ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                poisonedOpponent,
                StateBuilder.withHand(0, [{ templateId: 'bounce-item', type: 'item' }]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'the replacement should not take poison damage');
    });

    it('removes conditions when an effect evolves the active card', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('pull-evolution-item', 'item'), new EndTurnResponseMessage() ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withStatusEffect(0, 'poison'),
                StateBuilder.withHand(0, [{ templateId: 'pull-evolution-item', type: 'item' }]),
                StateBuilder.withDeck(0, [{ templateId: 'evolution-creature', type: 'creature' }]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('evolution-creature');
        expect(state.field.creatures[0][0].damageTaken).to.equal(0, 'the evolved card should not take poison damage');
    });
});
