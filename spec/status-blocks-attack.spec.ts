import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { StateBuilder } from './helpers/state-builder.js';

/*
 * Regression coverage for a real bug found via lambda-simulator: sleep/paralysis
 * were checked by ActionValidator.canUseAttack (used only by the intermediary/manual
 * handler's menu display) but never enforced by the authoritative 'attack-response'
 * event-handler validators, so an asleep/paralyzed active creature could still attack -
 * causing genuine infinite-stall timeouts (e.g. a Sing/sleep loop that never resolved).
 */
describe('Sleep/paralysis blocks attacking (event-handler validation)', () => {
    it('rejects an attack attempt from a sleeping active creature', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ expectRejected(new AttackResponseMessage(0), 'Asleep or paralyzed cannot attack') ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withStatusEffect(0, 'sleep'),
            ),
        });

        expect(getExecutedCount()).to.equal(0, 'the attack should have been rejected by validation');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'no damage should have been dealt');
    });

    it('rejects an attack attempt from a paralyzed active creature', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ expectRejected(new AttackResponseMessage(0), 'Asleep or paralyzed cannot attack') ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withStatusEffect(0, 'paralysis'),
            ),
        });

        expect(getExecutedCount()).to.equal(0, 'the attack should have been rejected by validation');
        expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'no damage should have been dealt');
    });

    it('still allows the same attack once no status effect is active (sanity baseline)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });

        expect(getExecutedCount()).to.equal(1);
        expect(state.field.creatures[1][0].damageTaken).to.equal(20, 'basic-creature\'s attack deals 20 damage');
    });
});
