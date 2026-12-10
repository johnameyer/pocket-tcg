import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { SelectActiveCardResponseMessage } from '../src/messages/response/select-active-card-response-message.js';
import { StateBuilder } from './helpers/state-builder.js';
import { runTestGame } from './helpers/test-helpers.js';

// basic-creature has 60 HP; hp-boost-stadium raises it to 80
describe('HP bonuses and knockouts', () => {
    it('knocks out a boosted active card once damage reaches its boosted HP', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withStadium('hp-boost-stadium'),
                StateBuilder.withDamage('basic-creature-1', 60),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });

        expect(state.points[0]).to.equal(1);
    });

    it('keeps a boosted benched card in play while damage is below its boosted HP', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                StateBuilder.withStadium('hp-boost-stadium'),
                StateBuilder.withDamage('basic-creature-0-0', 60),
            ),
        });

        expect(state.field.creatures[0]).to.have.length(2);
        expect(state.points[1]).to.equal(0);
    });

    it('removes exactly the knocked out cards when several benched cards go down together', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature', 'high-hp-creature' ]),
                StateBuilder.withDamage('basic-creature-0-0', 60),
                StateBuilder.withDamage('basic-creature-0-1', 60),
            ),
        });

        expect(state.field.creatures[0].map(card => card.fieldInstanceId)).to.deep.equal([ 'basic-creature-0', 'high-hp-creature-0-2' ]);
        expect(state.points[1]).to.equal(2);
    });
});
