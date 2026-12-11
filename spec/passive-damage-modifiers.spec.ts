import { expect } from 'chai';
import { AttackResponseMessage, PlayCardResponseMessage } from '../src/messages/response/index.js';
import { PreventDamageEffect } from '../src/repository/effect-types.js';
import { runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';
import { MockCardRepository } from './mock-repository.js';

const prevent = (target: PreventDamageEffect['target'], damageSource: PreventDamageEffect['damageSource']): PreventDamageEffect => (
    { type: 'prevent-damage', target, damageSource, duration: { type: 'until-end-of-turn' }}
);

const repository = new MockCardRepository({
    supporters: {
        'guard-active': {
            templateId: 'guard-active',
            name: 'Guard Active',
            effects: [{ type: 'passive', modifier: prevent({ player: 'self', position: 'active' }, { player: 'opponent' }) }],
        },
        'guard-their-bench': {
            templateId: 'guard-their-bench',
            name: 'Guard Their Bench',
            effects: [{ type: 'passive', modifier: prevent({ player: 'opponent', position: 'bench' }, { player: 'self' }) }],
        },
        'guard-their-active': {
            templateId: 'guard-their-active',
            name: 'Guard Their Active',
            effects: [{ type: 'passive', modifier: prevent({ player: 'opponent', position: 'active' }, { player: 'self' }) }],
        },
        'bench-boost': {
            templateId: 'bench-boost',
            name: 'Bench Boost',
            effects: [{
                type: 'passive',
                modifier: {
                    type: 'damage-boost',
                    amount: { type: 'multiplication', base: { type: 'constant', value: 10 }, multiplier: { type: 'constant', value: 3 }},
                    damageSource: { player: 'self' },
                    target: { player: 'opponent' },
                    duration: { type: 'until-end-of-turn' },
                },
            }],
        },
    },
});

const damageAfterPlaying = (card: string) => runTestGame({
    actions: [ new PlayCardResponseMessage(card, 'supporter'), new AttackResponseMessage(0) ],
    customRepository: repository,
    stateCustomizer: StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'high-hp-creature'),
        StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
        StateBuilder.withHand(0, [{ templateId: card, type: 'supporter' }]),
    ),
}).state.field.creatures[1][0].damageTaken;

describe('Passive damage modifiers', () => {
    it('does not let protection of your own creature stop your attacks', () => {
        expect(damageAfterPlaying('guard-active')).to.equal(20);
    });

    it('only protects the creature the effect names', () => {
        expect(damageAfterPlaying('guard-their-bench')).to.equal(20);
    });

    it('protects the named creature from the named player', () => {
        expect(damageAfterPlaying('guard-their-active')).to.equal(0);
    });

    it('adds a damage boost that has to be calculated', () => {
        expect(damageAfterPlaying('bench-boost')).to.equal(50);
    });
});
