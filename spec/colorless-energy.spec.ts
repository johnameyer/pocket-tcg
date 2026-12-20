import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { RetreatResponseMessage } from '../src/messages/response/retreat-response-message.js';
import { SelectEnergyResponseMessage } from '../src/messages/response/select-energy-response-message.js';
import { SelectTargetResponseMessage } from '../src/messages/response/select-target-response-message.js';
import { EnergyController, EnergyDictionary } from '../src/controllers/energy-controller.js';
import { StateBuilder } from './helpers/state-builder.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';

const repository = new MockCardRepository({
    creatures: {
        'fire-attacker': {
            templateId: 'fire-attacker',
            name: 'Fire Attacker',
            maxHp: 100,
            type: 'fire',
            weakness: 'water',
            retreatCost: 1,
            attacks: [{ name: 'Flame', damage: 20, energyRequirements: [{ type: 'fire', amount: 1 }] }],
        },
        'colorless-attacker': {
            templateId: 'colorless-attacker',
            name: 'Colorless Attacker',
            maxHp: 100,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{ name: 'Tackle', damage: 30, energyRequirements: [{ type: 'colorless', amount: 1 }] }],
        },
        'self-trainer': {
            templateId: 'self-trainer',
            name: 'Self Trainer',
            maxHp: 100,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{
                name: 'Training',
                damage: 0,
                energyRequirements: [{ type: 'colorless', amount: 1 }],
                effects: [{
                    type: 'energy-attach',
                    energyType: 'colorless',
                    amount: { type: 'constant', value: 1 },
                    target: { type: 'fixed', player: 'self', position: 'source' },
                }],
            }],
        },
        'bench-trainer': {
            templateId: 'bench-trainer',
            name: 'Bench Trainer',
            maxHp: 100,
            type: 'colorless',
            weakness: 'fighting',
            retreatCost: 1,
            attacks: [{
                name: 'Giga Turbo',
                damage: 0,
                energyRequirements: [{ type: 'colorless', amount: 1 }],
                effects: [{
                    type: 'energy-attach',
                    energyType: 'colorless',
                    amount: { type: 'constant', value: 1 },
                    target: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', position: 'bench' }},
                }],
            }],
        },
    },
    supporters: {
        'colorless-to-stage-2': {
            templateId: 'colorless-to-stage-2',
            name: 'Colorless To Stage 2',
            effects: [{
                type: 'energy-attach',
                energyType: 'colorless',
                amount: { type: 'constant', value: 1 },
                target: {
                    type: 'single-choice',
                    chooser: 'self',
                    criteria: { player: 'self', location: 'field', fieldCriteria: { cardCriteria: { stage: 2 }}},
                },
            }],
        },
        'discard-colorless': {
            templateId: 'discard-colorless',
            name: 'Discard Colorless',
            effects: [{
                type: 'energy-discard',
                energySource: {
                    type: 'fixed',
                    source: { location: 'field', fieldTarget: { type: 'fixed', player: 'opponent', position: 'active' }},
                    criteria: { energyTypes: [ 'colorless' ] },
                    count: 1,
                },
            }],
        },
        'transfer-colorless': {
            templateId: 'transfer-colorless',
            name: 'Transfer Colorless',
            effects: [{
                type: 'energy-transfer',
                source: {
                    type: 'fixed',
                    source: { location: 'field', fieldTarget: { type: 'fixed', player: 'self', position: 'active' }},
                    criteria: { energyTypes: [ 'colorless' ] },
                    count: 1,
                },
                target: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', position: 'bench' }},
            }],
        },
    },
});

const supporterCard = (templateId: string) => ({ templateId, type: 'supporter' as const });

describe('Colorless Energy', () => {
    describe('attaching by effect', () => {
        it('attaches to a Stage 2 creature (supporter shape)', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('colorless-to-stage-2', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'stage-2-creature' ]),
                    StateBuilder.withHand(0, [ supporterCard('colorless-to-stage-2') ]),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['stage-2-creature-0-0'].colorless).to.equal(1);
            expect(EnergyController.getTotalEnergyByInstance(state.energy, 'stage-2-creature-0-0')).to.equal(1, 'Colorless counts as one Energy');
            expect(state.energy.attachedEnergyByInstance['basic-creature-0']?.colorless || 0).to.equal(0);
        });

        it('attaches to this creature (attack shape)', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'self-trainer', [ 'fire-attacker' ]),
                    StateBuilder.withEnergy('self-trainer-0', { fire: 1 }),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['self-trainer-0'].colorless).to.equal(1);
            expect(state.energy.attachedEnergyByInstance['self-trainer-0'].fire).to.equal(1);
            expect(state.energy.attachedEnergyByInstance['fire-attacker-0-0']?.colorless || 0).to.equal(0);
        });

        it('attaches to a Benched creature (attack shape)', () => {
            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0),
                    new SelectTargetResponseMessage([{ playerId: 0, fieldIndex: 2 }]),
                ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'bench-trainer', [ 'fire-attacker', 'colorless-attacker' ]),
                    StateBuilder.withEnergy('bench-trainer-0', { fire: 1 }),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['colorless-attacker-0-1'].colorless).to.equal(1);
            expect(state.energy.attachedEnergyByInstance['fire-attacker-0-0']?.colorless || 0).to.equal(0);
            expect(state.energy.attachedEnergyByInstance['bench-trainer-0'].colorless).to.equal(0);
        });
    });

    describe('paying costs', () => {
        it('pays a colorless attack cost', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'colorless-attacker'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEnergy('colorless-attacker-0', { colorless: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(30);
        });

        it('does not pay a typed attack cost', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new AttackResponseMessage(0), 'Insufficient energy for attack') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'fire-attacker'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEnergy('fire-attacker-0', { colorless: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('typed Energy still pays a colorless attack cost', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'colorless-attacker'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withEnergy('colorless-attacker-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(30);
        });

        it('pays a retreat cost', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'fire-attacker', [ 'colorless-attacker' ]),
                    StateBuilder.withEnergy('fire-attacker-0', { colorless: 1 }),
                ),
            });

            expect(state.field.creatures[0][0].fieldInstanceId).to.equal('colorless-attacker-0-0');
            expect(state.energy.attachedEnergyByInstance['fire-attacker-0'].colorless).to.equal(0);
            expect(state.energy.discardedEnergy[0].colorless).to.equal(1);
        });

        describe('shortfall rule', () => {
            const dict = (energy: Partial<EnergyDictionary>): EnergyDictionary => ({ ...EnergyController.emptyEnergyDict(), ...energy });

            it('splits typed and colorless payment', () => {
                const cost = [{ type: 'fire', amount: 1 }, { type: 'colorless', amount: 1 }];
                expect(EnergyController.getEnergyShortfall(dict({ fire: 1, colorless: 1 }), cost)).to.equal(0);
                expect(EnergyController.getEnergyShortfall(dict({ fire: 2 }), cost)).to.equal(0);
                expect(EnergyController.getEnergyShortfall(dict({ colorless: 2 }), cost)).to.equal(1);
                expect(EnergyController.getEnergyShortfall(dict({ fire: 1 }), cost)).to.equal(1);
            });

            it('does not let typed Energy paying a typed cost also pay a colorless cost', () => {
                expect(EnergyController.getEnergyShortfall(dict({ fire: 1 }), [{ type: 'fire', amount: 1 }, { type: 'colorless', amount: 1 }])).to.equal(1);
            });
        });
    });

    describe('discarding and transferring', () => {
        it('discards a colorless Energy and tracks it in the discard', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('discard-colorless', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporterCard('discard-colorless') ]),
                    StateBuilder.withEnergy('basic-creature-1', { colorless: 1, fire: 1 }),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['basic-creature-1'].colorless).to.equal(0);
            expect(state.energy.attachedEnergyByInstance['basic-creature-1'].fire).to.equal(1);
            expect(state.energy.discardedEnergy[1].colorless).to.equal(1);
        });

        it('transfers a colorless Energy to a benched creature', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('transfer-colorless', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'fire-attacker' ]),
                    StateBuilder.withHand(0, [ supporterCard('transfer-colorless') ]),
                    StateBuilder.withEnergy('basic-creature-0', { colorless: 1, fire: 1 }),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].colorless).to.equal(0);
            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].fire).to.equal(1);
            expect(state.energy.attachedEnergyByInstance['fire-attacker-0-0'].colorless).to.equal(1);
        });
    });

    describe('Energy Zone', () => {
        it('never offers colorless Energy to generate', () => {
            const { state } = runTestGame({ actions: [] });

            for (const types of state.energy.availableTypes) {
                expect(types).to.not.include('colorless');
            }
            for (const current of [ ...state.energy.currentEnergy, ...state.energy.nextEnergy ]) {
                expect(current).to.not.equal('colorless');
            }
        });
    });

    describe('the discard pile', () => {
        const discardRepository = new MockCardRepository({
            supporters: {
                'discard-attach-supporter': {
                    templateId: 'discard-attach-supporter',
                    name: 'Discard Attach Supporter',
                    effects: [{
                        type: 'energy-transfer',
                        source: { type: 'single-choice', chooser: 'self', source: { location: 'discard', player: 'self' }, count: 1 },
                        target: { type: 'fixed', player: 'self', position: 'active' },
                    }],
                },
            },
        });
        const supporter = { templateId: 'discard-attach-supporter', type: 'supporter' as const };

        it('attaches a discarded colorless Energy without a type choice when it is the only type', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('discard-attach-supporter', 'supporter') ],
                customRepository: discardRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter ]),
                    StateBuilder.withDiscardedEnergy(0, { colorless: 1 }),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'Should resolve without asking for a type');
            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].colorless).to.equal(1, 'The colorless Energy should be attached');
            expect(state.energy.discardedEnergy[0].colorless).to.equal(0, 'It should leave the discard pile');
        });

        it('offers colorless alongside typed Energy when choosing from the discard pile', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('discard-attach-supporter', 'supporter'),
                    new SelectEnergyResponseMessage([{ playerId: 0, fieldIndex: -1, energyType: 'colorless' }]),
                ],
                customRepository: discardRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ supporter ]),
                    StateBuilder.withDiscardedEnergy(0, { fire: 1, colorless: 1 }),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Should play the supporter and answer the type choice');
            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].colorless).to.equal(1, 'The chosen colorless Energy should be attached');
            expect(state.energy.discardedEnergy[0].fire).to.equal(1, 'The fire Energy should stay in the discard pile');
        });
    });
});
