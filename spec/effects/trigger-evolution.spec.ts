import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { AttachEnergyResponseMessage } from '../../src/messages/response/attach-energy-response-message.js';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { EvolveResponseMessage } from '../../src/messages/response/evolve-response-message.js';
import { CreatureData } from '../../src/repository/card-types.js';
import { Controllers } from '../../src/controllers/controllers.js';
import { getCurrentTemplateId } from '../../src/utils/field-card-utils.js';
import { getEffectiveMaxHp } from '../../src/utils/effective-hp.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

describe('Triggers of an evolved creature', () => {
    const creature = (templateId: string, name: string, overrides: Partial<CreatureData> = {}): CreatureData => ({
        templateId,
        name,
        maxHp: 200,
        type: 'water',
        weakness: 'grass',
        retreatCost: 2,
        attacks: [{ name: 'Splash', damage: 20, energyRequirements: [{ type: 'water', amount: 1 }] }],
        ...overrides,
    });

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain', 'Plain'),
            sprout: creature('sprout', 'Sprout', { maxHp: 100 }),
            bloom: creature('bloom', 'Bloom', { maxHp: 150, previousStageName: 'Sprout' }),
            // On being played (including evolving into it), gets +40 HP for as long as it is in play
            'shielded-bloom': creature('shielded-bloom', 'Shielded Bloom', {
                maxHp: 150,
                previousStageName: 'Sprout',
                ability: {
                    name: 'Bloom Shield',
                    trigger: { type: 'on-play' },
                    effects: [{
                        type: 'passive',
                        modifier: { type: 'hp-bonus', amount: { type: 'constant', value: 40 }, target: { isSource: true }, duration: { type: 'while-in-play' }},
                    }],
                },
            }),
            // Whenever energy is attached, deals 20 damage to the creature that received it
            watcher: creature('watcher', 'Watcher', {
                ability: {
                    name: 'Energy Watch',
                    trigger: { type: 'energy-attachment' },
                    effects: [{ type: 'hp', operation: 'damage', amount: { type: 'constant', value: 20 }, target: { type: 'contextual', reference: 'trigger-target' }}],
                },
            }),
        },
        tools: {
            // At the end of the turn, heals 20 damage from the creature holding it
            'mending-charm': {
                templateId: 'mending-charm',
                name: 'Mending Charm',
                trigger: { type: 'end-of-turn', turn: 'own' },
                effects: [{ type: 'hp', operation: 'heal', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'source' }}],
            },
        },
    });

    const maxHp = (state: ControllerState<Controllers>, playerId: number, fieldIndex: number) => getEffectiveMaxHp(
        repository, state.effects.activePassiveEffects, state.energy.attachedEnergyByInstance, state.field.creatures[playerId][fieldIndex], playerId, fieldIndex,
    );

    const evolveSprout = (evolution: string) => StateBuilder.combine(
        StateBuilder.withCreatures(0, 'sprout', [ 'plain' ]),
        StateBuilder.withCreatures(1, 'plain'),
        StateBuilder.withTurnNumber(5),
        StateBuilder.withHand(0, [{ templateId: evolution }]),
    );

    it('should bind a passive registered by the trigger to the evolved creature', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('shielded-bloom', 0) ],
            customRepository: repository,
            stateCustomizer: evolveSprout('shielded-bloom'),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('shielded-bloom', 'Should have evolved');
        expect(maxHp(state, 0, 0)).to.equal(190, 'The evolved creature should get the bonus');
        expect(maxHp(state, 0, 1)).to.equal(200, 'The benched creature should not get the bonus');
        expect(state.effects.activePassiveEffects.find(effect => effect.effectName === 'Shielded Bloom\'s Bloom Shield')?.cardInstanceId)
            .to.equal('sprout-0', 'Should be bound to the stable field instance');
    });

    it('should find the tool of the creature after it evolves', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('bloom', 0), new EndTurnResponseMessage() ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                evolveSprout('bloom'),
                StateBuilder.withTool('sprout-0', 'mending-charm'),
                StateBuilder.withDamage('sprout-0', 50),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('bloom', 'Should have evolved');
        expect(state.turn).to.equal(1, 'Should have ended the turn');
        expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'The tool should have healed its holder');
    });

    it('should resolve the creature that received energy after it evolves', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('bloom', 0), new AttachEnergyResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'sprout', [ 'watcher' ]),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withTurnNumber(5),
                StateBuilder.withHand(0, [{ templateId: 'bloom' }]),
                StateBuilder.withCurrentEnergy(0, 'water'),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('bloom', 'Should have evolved');
        expect(state.energy.attachedEnergyByInstance['sprout-0'].water).to.equal(1, 'Should have attached the energy');
        expect(state.field.creatures[0][0].damageTaken).to.equal(20, 'The evolved creature should have been damaged');
    });
});
