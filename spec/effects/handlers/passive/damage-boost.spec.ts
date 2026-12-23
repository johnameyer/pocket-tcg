import { expect } from 'chai';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';
import { damageOn, supporterCard } from '../../../helpers/card-fixtures.js';

describe('Damage Boost Effect', () => {
    const testRepository = new MockCardRepository({
        creatures: {
            'basic-attacker': {
                templateId: 'basic-attacker',
                name: 'Basic Attacker',
                maxHp: 80,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{
                    name: 'Fire Punch',
                    damage: 30,
                    energyRequirements: [{ type: 'fire', amount: 1 }],
                }],
            },
        },
        supporters: {
            'damage-boost-supporter': {
                templateId: 'damage-boost-supporter',
                name: 'Power Boost',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'damage-boost',
                        amount: { type: 'constant', value: 20 },
                        damageSource: { player: 'self', position: 'active' },
                        target: { player: 'opponent', position: 'active' },
                        duration: { type: 'until-end-of-turn' },
                    },
                }],
            },
        },
    });

    it('should boost attack damage after playing supporter', () => {
        const { state } = runTestGame({
            actions: [
                new PlayCardResponseMessage('damage-boost-supporter', 'supporter'),
                new AttackResponseMessage(0),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-attacker'),
                StateBuilder.withCreatures(1, 'high-hp-creature'), // Target
                StateBuilder.withHand(0, [ supporterCard('damage-boost-supporter') ]),
                StateBuilder.withEnergy('basic-attacker-0', { fire: 1 }),
            ),
        });

        expect(damageOn(state, 1)).to.equal(50, 'Should deal 50 damage (30 base + 20 boost)');
    });
});

describe('Calculated damage boost', () => {
    const repository = new MockCardRepository({
        supporters: {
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

    const damageAfterPlaying = (card: string) => damageOn(runTestGame({
        actions: [ new PlayCardResponseMessage(card, 'supporter'), new AttackResponseMessage(0) ],
        customRepository: repository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withCreatures(1, 'high-hp-creature'),
            StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            StateBuilder.withHand(0, [ supporterCard(card) ]),
        ),
    }).state, 1);

    it('adds a damage boost that has to be calculated', () => {
        expect(damageAfterPlaying('bench-boost')).to.equal(50);
    });
});
