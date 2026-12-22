import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../../../src/controllers/controllers.js';
import { ScriptedResponse } from '../../../src/testing/scripted-responses.js';
import { EvolveResponseMessage } from '../../../src/messages/response/evolve-response-message.js';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { SelectEnergyResponseMessage } from '../../../src/messages/response/select-energy-response-message.js';
import { SelectTargetResponseMessage } from '../../../src/messages/response/select-target-response-message.js';
import { CreatureData } from '../../../src/repository/card-types.js';
import { Effect } from '../../../src/repository/effect-types.js';
import { FieldTargetCriteria } from '../../../src/repository/targets/field-target.js';
import { isPendingEnergySelection, isPendingFieldSelection } from '../../../src/effects/pending-selection-types.js';
import { getCurrentTemplateId } from '../../../src/utils/field-card-utils.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';

/*
 * Energy is attached to a creature by its stable field instance id, which stays the same when the creature
 * evolves, while the id of its current stage changes. Choosing a creature by criteria on its energy
 * (and auto-selecting when only one creature qualifies) must therefore keep finding an evolved creature's energy.
 */
describe('Energy effects choosing an evolved creature by the energy it has', () => {
    const creature = (templateId: string, overrides: Partial<CreatureData> = {}): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 100,
        type: 'water',
        weakness: 'grass',
        retreatCost: 1,
        attacks: [{ name: 'Splash', damage: 20, energyRequirements: [{ type: 'water', amount: 1 }] }],
        ...overrides,
    });

    const withWater: FieldTargetCriteria = { player: 'self', location: 'field', fieldCriteria: { hasEnergy: { water: 1 }}};
    const item = (templateId: string, effect: Effect<never>) => ({ templateId, name: templateId, effects: [ effect ] });

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain'),
            sprout: creature('sprout'),
            bloom: creature('bloom', { maxHp: 150, previousStageName: 'sprout' }),
        },
        items: {
            // Attach a fire energy to one of your creatures that has a water energy
            'attach-to-charged': item('attach-to-charged', {
                type: 'energy-attach',
                energyType: 'fire',
                amount: { type: 'constant', value: 1 },
                target: { type: 'single-choice', chooser: 'self', criteria: withWater },
            }),
            // Move a water energy from one of your benched creatures that has one to your active creature
            'move-from-charged': item('move-from-charged', {
                type: 'energy-transfer',
                source: {
                    type: 'field',
                    fieldTarget: { type: 'single-choice', chooser: 'self', criteria: { ...withWater, position: 'bench' }},
                    criteria: { energyTypes: [ 'water' ] },
                    count: 1,
                },
                target: { type: 'fixed', player: 'self', position: 'active' },
            }),
            // Discard a water energy from one of your creatures that has one
            'discard-from-charged': item('discard-from-charged', {
                type: 'energy-discard',
                energySource: {
                    type: 'field',
                    fieldTarget: { type: 'single-choice', chooser: 'self', criteria: withWater },
                    criteria: { energyTypes: [ 'water' ] },
                    count: 1,
                },
            }),
            // Attach a water energy to one of your benched creatures
            'water-to-bench': item('water-to-bench', {
                type: 'energy-attach',
                energyType: 'water',
                amount: { type: 'constant', value: 1 },
                target: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', position: 'bench' }},
            }),
        },
    });

    type Energy = Partial<Record<'water' | 'fire', number>>;
    type Kind = 'attach' | 'move' | 'discard';

    const effects: Array<{ kind: Kind; templateId: string }> = [
        { kind: 'attach', templateId: 'attach-to-charged' },
        { kind: 'move', templateId: 'move-from-charged' },
        { kind: 'discard', templateId: 'discard-from-charged' },
    ];

    /*
     * Attaching asks which creature to attach to (a target selection); moving and discarding ask which creature
     * to take a water energy from (an energy selection)
     */
    const select = (kind: Kind, fieldIndex: number) => kind === 'attach'
        ? new SelectTargetResponseMessage([{ playerId: 0, fieldIndex }])
        : new SelectEnergyResponseMessage([{ playerId: 0, fieldIndex, energyType: 'water' }]);
    const rejection = (kind: Kind) => kind === 'attach' ? 'Invalid target selection' : 'Invalid energy selection';
    const offeredPositions = (pending: ControllerState<Controllers>['turnState']['pendingSelection']) => {
        if (pending && isPendingFieldSelection(pending)) {
            return pending.availableTargets.map(({ playerId, fieldIndex }) => ({ playerId, fieldIndex }));
        }
        if (pending && isPendingEnergySelection(pending)) {
            return pending.availableEnergy.map(({ playerId, fieldIndex }) => ({ playerId, fieldIndex }));
        }
        return undefined;
    };

    const energyOf = (state: ControllerState<Controllers>, instanceId: string) => {
        const energy = state.energy.attachedEnergyByInstance[instanceId];
        return { water: energy?.water ?? 0, fire: energy?.fire ?? 0 };
    };

    const evolvedSprout = 'sprout-0-0';

    type Timing = {
        name: string;
        /** The creature evolved earlier (before the turn) or this turn (by the script) */
        evolved: 'earlier' | 'this turn';
        /** The energy was attached before or after the creature evolved */
        energy: 'before' | 'after';
    };
    const timings: Timing[] = [
        { name: 'evolved earlier, energy attached before', evolved: 'earlier', energy: 'before' },
        { name: 'evolved earlier, energy attached after', evolved: 'earlier', energy: 'after' },
        { name: 'evolved this turn, energy attached before', evolved: 'this turn', energy: 'before' },
        { name: 'evolved this turn, energy attached after', evolved: 'this turn', energy: 'after' },
    ];

    /**
     * Plays a game in which the first benched creature is an evolved sprout (a bloom) with a water energy,
     * after the script has put the energy and the evolution in place in the order of the timing.
     * @param bench the creatures behind the sprout
     * @param benchEnergy the water energy of the creatures behind the sprout, by their field instance id
     * @param afterSetup the responses to give once the evolved creature has its energy
     */
    const play = (
        timing: Timing,
        templateId: string,
        afterSetup: ScriptedResponse[],
        bench: string[] = [],
        benchEnergy: Record<string, Energy> = {},
    ) => {
        const evolveThisTurn = timing.evolved === 'this turn';
        const attachAfter = timing.energy === 'after';
        // Attaching the energy by item picks the lone sprout on the bench without a prompt
        const attachItem = attachAfter ? [ new PlayCardResponseMessage('water-to-bench', 'item') ] : [];
        const setup: ScriptedResponse[] = [
            ...(evolveThisTurn ? [ new EvolveResponseMessage('bloom', 1) ] : []),
            ...attachItem,
        ];
        const hand = [
            { templateId, type: 'item' as const },
            ...(attachAfter ? [{ templateId: 'water-to-bench', type: 'item' as const }] : []),
            ...(evolveThisTurn ? [{ templateId: 'bloom' }] : []),
        ];
        const customizers = [
            StateBuilder.withCreatures(0, 'plain', [ 'sprout', ...bench ]),
            StateBuilder.withCreatures(1, 'plain'),
            StateBuilder.withHand(0, hand),
            StateBuilder.withTurnNumber(5),
            ...(evolveThisTurn ? [] : [ StateBuilder.withEvolution(evolvedSprout, 'bloom') ]),
            ...(attachAfter ? [] : [ StateBuilder.withEnergy(evolvedSprout, { water: 1 }) ]),
            ...Object.entries(benchEnergy).map(([ instanceId, energy ]) => StateBuilder.withEnergy(instanceId, energy)),
        ];
        const result = runTestGame({
            actions: [ ...setup, new PlayCardResponseMessage(templateId, 'item'), ...afterSetup ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(...customizers),
        });
        expect(getCurrentTemplateId(result.state.field.creatures[0][1])).to.equal('bloom', 'The sprout should be evolved');
        return result;
    };

    describe('auto-selecting the only creature with the energy', () => {
        for (const { kind, templateId } of effects) {
            for (const timing of timings) {
                it(`should apply ${kind} to the evolved creature without a prompt (${timing.name})`, () => {
                    const { state } = play(timing, templateId, []);

                    expect(state.turnState.pendingSelection, 'The evolved creature is the only choice').to.be.undefined;
                    expect(energyOf(state, evolvedSprout)).to.deep.equal(kind === 'attach' ? { water: 1, fire: 1 } : { water: 0, fire: 0 });
                    if (kind === 'move') {
                        expect(energyOf(state, 'plain-0').water).to.equal(1, 'The active creature should have received the energy');
                    } else {
                        expect(energyOf(state, 'plain-0')).to.deep.equal({ water: 0, fire: 0 }, 'The creature without energy should be untouched');
                    }
                });
            }
        }
    });

    describe('choosing between the evolved creature and another with the energy', () => {
        // The evolved sprout is at position 1, the other creature with energy at 2 and one without at 3
        const bench = [ 'plain', 'plain' ];
        const benchEnergy = { 'plain-0-1': { water: 1 }};
        const evolvedOptions = timings.filter(timing => timing.energy === 'before');

        for (const { kind, templateId } of effects) {
            for (const timing of evolvedOptions) {
                it(`should list both creatures for ${kind} (${timing.name})`, () => {
                    const { state } = play(timing, templateId, [], bench, benchEnergy);

                    // The creature without energy and the active creature are not offered
                    expect(offeredPositions(state.turnState.pendingSelection)).to.deep.equal([{ playerId: 0, fieldIndex: 1 }, { playerId: 0, fieldIndex: 2 }]);
                });

                it(`should resolve ${kind} on the evolved creature when it is selected by position (${timing.name})`, () => {
                    const { state, getExecutedCount } = play(timing, templateId, [ select(kind, 1) ], bench, benchEnergy);

                    expect(getExecutedCount()).to.equal(2 + (timing.evolved === 'this turn' ? 1 : 0), 'The item and the selection should both be accepted');
                    expect(state.turnState.pendingSelection).to.be.undefined;
                    if (kind === 'attach') {
                        expect(energyOf(state, evolvedSprout)).to.deep.equal({ water: 1, fire: 1 });
                        expect(energyOf(state, 'plain-0-1'), 'The other creature should be untouched').to.deep.equal({ water: 1, fire: 0 });
                    } else {
                        expect(energyOf(state, evolvedSprout).water).to.equal(0, 'The evolved creature should have lost its energy');
                        expect(energyOf(state, 'plain-0-1').water).to.equal(1, 'The other creature should keep its energy');
                    }
                });

                it(`should resolve ${kind} on the other creature when it is selected by position (${timing.name})`, () => {
                    const { state } = play(timing, templateId, [ select(kind, 2) ], bench, benchEnergy);

                    expect(energyOf(state, evolvedSprout).water).to.equal(1, 'The evolved creature should keep its energy');
                    expect(energyOf(state, 'plain-0-1')).to.deep.equal(kind === 'attach' ? { water: 1, fire: 1 } : { water: 0, fire: 0 });
                });

                it(`should reject selecting a creature without the energy for ${kind} (${timing.name})`, () => {
                    const { state } = play(
                        timing,
                        templateId,
                        [ expectRejected(select(kind, 3), rejection(kind)) ],
                        bench,
                        benchEnergy,
                    );

                    // An invalid selection abandons the effect rather than being retried
                    expect(state.turnState.pendingSelection).to.be.undefined;
                    expect(energyOf(state, evolvedSprout)).to.deep.equal({ water: 1, fire: 0 }, 'The evolved creature should be untouched');
                    expect(energyOf(state, 'plain-0-1')).to.deep.equal({ water: 1, fire: 0 }, 'The other creature should be untouched');
                    expect(energyOf(state, 'plain-0-2')).to.deep.equal({ water: 0, fire: 0 }, 'The creature without energy should be untouched');
                });
            }
        }
    });
});
