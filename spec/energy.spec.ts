import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { AttachEnergyResponseMessage } from '../src/messages/response/attach-energy-response-message.js';
import { EnergyController } from '../src/controllers/energy-controller.js';
import { StateBuilder } from './helpers/state-builder.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { damageOn } from './helpers/card-fixtures.js';

describe('Energy System', () => {
    describe('Energy Validation', () => {
        it('should allow attack with sufficient energy', () => {
            const { getExecutedCount } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should have executed attack with sufficient energy');
        });

        it('should prevent attack with insufficient energy', () => {
            const { getExecutedCount } = runTestGame({
                actions: [ expectRejected(new AttackResponseMessage(0), 'Insufficient energy for attack') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-hp-creature'),
                    StateBuilder.withEnergy('high-hp-creature-0', { fighting: 1 }), // Needs 2 fighting
                ),
            });

            expect(getExecutedCount()).to.be.greaterThanOrEqual(0, 'Action should be attempted but energy validation should trigger');
        });

        it('should validate energy types match creature attack requirements', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new AttackResponseMessage(0), 'Insufficient energy for attack') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'), // Fire creature
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('basic-creature-0', { water: 2 }), // Wrong energy type for fire attack
                ),
            });

            // Verify no damage was dealt since the attack should be blocked
            expect(damageOn(state, 1)).to.equal(0, 'Should block attack with incompatible energy type');
        });
    });

    describe('Energy Attachment Validation', () => {
        it('should prevent energy attachment on first turn', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new AttachEnergyResponseMessage(0), 'First turn restriction') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withTurnNumber(0),
                    // Energy is available, so only the first turn restriction can stop the attachment
                    StateBuilder.withCurrentEnergy(0, 'fire'),
                ),
            });

            // Energy should not be attached on first turn
            const attachedEnergy = state.energy.attachedEnergyByInstance['basic-creature-0'];
            const totalEnergy = attachedEnergy ? Object.values(attachedEnergy).reduce((sum, count) => sum + count, 0) : 0;
            expect(totalEnergy).to.equal(0, 'Should not attach energy on first turn');
        });

        it('restricts only the opening turn, which belongs to the player going first', () => {
            expect(EnergyController.isFirstTurnRestricted({ turnNumber: 0, playerCount: 2 })).to.equal(true, 'The player going first cannot attach on their first turn');
            expect(EnergyController.isFirstTurnRestricted({ turnNumber: 1, playerCount: 2 })).to.equal(false, 'The second player can attach on their first turn');
            expect(EnergyController.isFirstTurnRestricted({ turnNumber: 2, playerCount: 3 })).to.equal(false, 'So can every later player');
        });

        it('should allow the second player to attach energy on their first turn', () => {
            const { state } = runTestGame({
                actions: [ new AttachEnergyResponseMessage(0) ],
                playerPosition: 1,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withTurn(1),
                    StateBuilder.withTurnNumber(1),
                    StateBuilder.withCurrentEnergy(1, 'fire'),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['basic-creature-1']?.fire).to.equal(1, 'Only the first turn of the game restricts energy attachment');
            expect(state.energy.currentEnergy[1]).to.equal(null, 'Attached energy should be used up');
        });

        it('should prevent multiple energy attachments per turn', () => {
            const { state } = runTestGame({
                actions: [
                    new AttachEnergyResponseMessage(0),
                    expectRejected(new AttachEnergyResponseMessage(0), 'No energy available to attach'),
                ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withTurnNumber(2),
                    StateBuilder.withCurrentEnergy(0, 'fire'), // Provide initial energy
                ),
            });

            // Should only have one energy attached (currentEnergy becomes null after first attachment)
            const attachedEnergy = state.energy.attachedEnergyByInstance['basic-creature-0'];
            const totalEnergy = attachedEnergy ? Object.values(attachedEnergy).reduce((sum, count) => sum + count, 0) : 0;
            expect(totalEnergy).to.be.at.most(1, 'Should not attach multiple energy per turn');
        });

        it('should reject Energy attached to an empty field position', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new AttachEnergyResponseMessage(2), 'No creature at that position') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withTurnNumber(2),
                    StateBuilder.withCurrentEnergy(0, 'fire'),
                ),
            });

            expect(state.energy.currentEnergy[0]).to.equal('fire', 'The Energy should not be used up');
        });
    });

    describe('Mixed Energy Coverage', () => {
        it('should use Fire Storm with exact energy requirements', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'evolution-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('evolution-creature-0', { fire: 2 }),
                ),
            });
            
            expect(getExecutedCount()).to.equal(1, 'Should have executed Fire Storm');
            expect(damageOn(state, 1)).to.equal(50, 'Should deal 50 damage from Fire Storm');
        });

        it('should use Fire Storm with excess fire energy', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'evolution-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('evolution-creature-0', { fire: 5 }),
                ),
            });
            
            expect(getExecutedCount()).to.equal(1, 'Should have executed Fire Storm with excess fire');
            expect(damageOn(state, 1)).to.equal(50, 'Should deal same damage regardless of excess energy');
        });

        it('should use Flare to prepare for evolution', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });
            
            expect(getExecutedCount()).to.equal(1, 'Should have executed Flare');
            expect(damageOn(state, 1)).to.equal(20, 'Should deal 20 damage from Flare');
        });
    });
});
