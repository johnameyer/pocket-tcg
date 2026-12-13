import { expect } from 'chai';
import { runTestGame } from '../../helpers/test-helpers.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { MockCardRepository } from '../../mock-repository.js';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../../src/messages/response/attack-response-message.js';
import { RetreatResponseMessage } from '../../../src/messages/response/retreat-response-message.js';

describe('Stadium Discard Effect', () => {
    const testRepository = new MockCardRepository({
        creatures: {
            'stadium-discard-attacker': {
                templateId: 'stadium-discard-attacker',
                name: 'Stadium Discard Attacker',
                maxHp: 80,
                type: 'fighting',
                retreatCost: 1,
                attacks: [{
                    name: 'Stadium Breaker',
                    damage: 20,
                    energyRequirements: [{ type: 'fighting', amount: 1 }],
                    effects: [{ type: 'stadium-discard' }],
                }],
            },
        },
        items: {
            'stadium-discard-item': {
                templateId: 'stadium-discard-item',
                name: 'Stadium Discard Item',
                effects: [{ type: 'stadium-discard' }],
            },
        },
    });

    it('should discard own stadium to own discard pile', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('stadium-discard-item', 'item') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [{ templateId: 'stadium-discard-item', type: 'item' }]),
                StateBuilder.withStadium('basic-stadium', 0),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Item should be playable with a stadium in play');
        expect(state.stadium.activeStadium).to.be.undefined;
        expect(state.discard[0].some(card => card.templateId === 'basic-stadium')).to.be.true;
        expect(state.discard[1]).to.have.length(0);
    });

    it('should discard opponent stadium to opponent discard pile', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('stadium-discard-item', 'item') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [{ templateId: 'stadium-discard-item', type: 'item' }]),
                StateBuilder.withStadium('basic-stadium', 1),
            ),
        });

        expect(state.stadium.activeStadium).to.be.undefined;
        expect(state.discard[1].some(card => card.templateId === 'basic-stadium')).to.be.true;
        expect(state.discard[0].some(card => card.templateId === 'basic-stadium')).to.be.false;
    });

    it('should discard the stadium when attacking', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'stadium-discard-attacker'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('stadium-discard-attacker-0', { fighting: 1 }),
                StateBuilder.withStadium('basic-stadium', 1),
            ),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Attack damage should still apply');
        expect(state.stadium.activeStadium).to.be.undefined;
        expect(state.discard[1].some(card => card.templateId === 'basic-stadium')).to.be.true;
    });

    it('should stop applying the stadium passive effects once discarded', () => {
        // Tank creature has retreat cost 3; with only 2 energy it can only retreat while the stadium reduces the cost
        const { state } = runTestGame({
            actions: [
                new PlayCardResponseMessage('stadium-discard-item', 'item'),
                new RetreatResponseMessage(1),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'tank-creature', [ 'basic-creature' ]),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('tank-creature-0', { fighting: 2 }),
                StateBuilder.withHand(0, [{ templateId: 'stadium-discard-item', type: 'item' }]),
                StateBuilder.withStadium('retreat-cost-stadium', 0),
            ),
        });

        expect(state.stadium.activeStadium).to.be.undefined;
        expect(state.effects.activePassiveEffects).to.have.length(0, 'Stadium passive effects should be removed');
        expect(state.field.creatures[0][0].evolutionStack[0].templateId).to.equal('tank-creature', 'Retreat should fail without the stadium cost reduction');
        expect(state.energy.attachedEnergyByInstance['tank-creature-0'].fighting).to.equal(2, 'No energy should be spent on a failed retreat');
    });

    it('should still attack without discarding when no stadium is in play', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'stadium-discard-attacker'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('stadium-discard-attacker-0', { fighting: 1 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Attack should be usable without a stadium in play');
        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'Attack damage should still apply');
        expect(state.discard[0]).to.have.length(0);
        expect(state.discard[1]).to.have.length(0);
    });

    it('should not allow playing an item that only discards a stadium when no stadium is in play', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('stadium-discard-item', 'item') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [{ templateId: 'stadium-discard-item', type: 'item' }]),
            ),
        });

        expect(getExecutedCount()).to.equal(0, 'Item should not be playable without a stadium in play');
        expect(state.hand[0].some(card => card.templateId === 'stadium-discard-item')).to.be.true;
    });
});
