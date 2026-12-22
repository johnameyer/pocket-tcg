import { expect } from 'chai';
import { runTestGame } from '../helpers/test-helpers.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { MockCardRepository } from '../mock-repository.js';
import { PlayCardResponseMessage } from '../../src/messages/response/index.js';
import { FieldTargetCriteria } from '../../src/repository/criteria/field-target-criteria.js';
import { PlayerScope } from '../../src/repository/targets/player-target.js';
import { getPlayersInScope, matchesPlayerScope } from '../../src/utils/player-target-utils.js';

const damageAll = (templateId: string, player: PlayerScope) => ({
    templateId,
    name: templateId,
    effects: [{
        type: 'hp' as const,
        operation: 'damage' as const,
        amount: { type: 'constant' as const, value: 20 },
        target: { type: 'all-matching' as const, criteria: { player, location: 'field' as const }},
    }],
});

describe('Player scope', () => {
    it('requires player on field criteria', () => {
        // @ts-expect-error - player must be stated, 'either' included
        const omitted: FieldTargetCriteria = { location: 'field' };
        expect(omitted.location).to.equal('field');
    });

    describe('helpers', () => {
        it('lists the players in each scope, source player first', () => {
            expect(getPlayersInScope('self', 1)).to.deep.equal([ 1 ]);
            expect(getPlayersInScope('opponent', 1)).to.deep.equal([ 0 ]);
            expect(getPlayersInScope('either', 1)).to.deep.equal([ 1, 0 ]);
        });

        it('matches every player for either only', () => {
            expect(matchesPlayerScope(0, 'either', 0)).to.equal(true);
            expect(matchesPlayerScope(1, 'either', 0)).to.equal(true);
            expect(matchesPlayerScope(0, 'self', 0)).to.equal(true);
            expect(matchesPlayerScope(1, 'self', 0)).to.equal(false);
            expect(matchesPlayerScope(1, 'opponent', 0)).to.equal(true);
            expect(matchesPlayerScope(0, 'opponent', 0)).to.equal(false);
        });
    });

    describe('all-matching field target', () => {
        const repository = new MockCardRepository({
            supporters: {
                'damage-either': damageAll('damage-either', 'either'),
                'damage-self': damageAll('damage-self', 'self'),
                'damage-opponent': damageAll('damage-opponent', 'opponent'),
            },
        });
        const damageAfterPlaying = (templateId: string) => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage(templateId, 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-hp-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withCreatures(1, 'high-hp-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withHand(0, [{ templateId, type: 'supporter' }]),
                ),
            });
            return state.field.creatures.map(creatures => creatures.map(creature => creature.damageTaken));
        };

        it('either hits both fields', () => {
            expect(damageAfterPlaying('damage-either')).to.deep.equal([[ 20, 20 ], [ 20, 20 ]]);
        });

        it('self hits only the source player', () => {
            expect(damageAfterPlaying('damage-self')).to.deep.equal([[ 20, 20 ], [ 0, 0 ]]);
        });

        it('opponent hits only the opponent', () => {
            expect(damageAfterPlaying('damage-opponent')).to.deep.equal([[ 0, 0 ], [ 20, 20 ]]);
        });
    });
});
