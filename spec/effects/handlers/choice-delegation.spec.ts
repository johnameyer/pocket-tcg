import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../../src/messages/response/attack-response-message.js';
import { SelectChoiceResponseMessage } from '../../../src/messages/response/select-choice-response-message.js';
import { SelectTargetResponseMessage } from '../../../src/messages/response/select-target-response-message.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';

describe('Choice Delegation Effect', () => {
    describe('basic choice between two effects', () => {
        const testRepository = new MockCardRepository({
            supporters: {
                'choice-supporter': {
                    templateId: 'choice-supporter',
                    name: 'Choice Supporter',
                    effects: [{
                        type: 'choice-delegation',
                        choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Draw 3', value: 'Draw 3' }, { name: 'Heal 20', value: 'Heal 20' }] },
                        options: [
                            {
                                name: 'Draw 3',
                                effects: [{
                                    type: 'draw',
                                    amount: { type: 'constant', value: 3 },
                                }],
                            },
                            {
                                name: 'Heal 20',
                                effects: [{
                                    type: 'hp',
                                    amount: { type: 'constant', value: 20 },
                                    target: { type: 'fixed', player: 'self', position: 'active' },
                                    operation: 'heal',
                                }],
                            },
                        ],
                    }],
                },
            },
        });

        it('should apply the first option when chosen', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('choice-supporter', 'supporter'),
                    new SelectChoiceResponseMessage([ 'Draw 3' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withDamage('basic-creature-0', 30),
                    StateBuilder.withHand(0, [{ templateId: 'choice-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, Array(5).fill({ templateId: 'basic-creature', type: 'creature' })),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Both the play and the choice should be accepted');
            expect(state.hand[0].length).to.equal(3, 'Should draw 3 cards when Draw 3 is chosen');
            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should not heal when Draw 3 is chosen');
        });

        it('should apply the second option when chosen', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('choice-supporter', 'supporter'),
                    new SelectChoiceResponseMessage([ 'Heal 20' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withDamage('basic-creature-0', 30),
                    StateBuilder.withHand(0, [{ templateId: 'choice-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, Array(5).fill({ templateId: 'basic-creature', type: 'creature' })),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Both the play and the choice should be accepted');
            expect(state.hand[0].length).to.equal(0, 'Should not draw any cards when Heal 20 is chosen');
            expect(state.field.creatures[0][0].damageTaken).to.equal(10, 'Should heal 20 damage');
        });
    });

    describe('choice in attack effects', () => {
        const testRepository = new MockCardRepository({
            creatures: {
                'choice-attacker': {
                    templateId: 'choice-attacker',
                    name: 'Choice Attacker',
                    maxHp: 80,
                    type: 'fire',
                    retreatCost: 1,
                    attacks: [{
                        name: 'Dual Option',
                        damage: 0,
                        energyRequirements: [{ type: 'fire', amount: 1 }],
                        effects: [{
                            type: 'choice-delegation',
                            choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Deal 30', value: 'Deal 30' }, { name: 'Apply Status', value: 'Apply Status' }] },
                            options: [
                                {
                                    name: 'Deal 30',
                                    effects: [{
                                        type: 'hp',
                                        amount: { type: 'constant', value: 30 },
                                        target: { type: 'fixed', player: 'opponent', position: 'active' },
                                        operation: 'damage',
                                    }],
                                },
                                {
                                    name: 'Apply Status',
                                    effects: [{
                                        type: 'status',
                                        condition: 'poison',
                                        target: { type: 'fixed', player: 'opponent', position: 'active' },
                                    }],
                                },
                            ],
                        }],
                    }],
                },
            },
        });

        it('should deal damage when damage option is chosen', () => {
            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0),
                    new SelectChoiceResponseMessage([ 'Deal 30' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'choice-attacker'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('choice-attacker-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(30, 'Should deal 30 damage');
            expect(state.statusEffects.activeStatusEffects[1]).to.have.length(0, 'Should not apply status');
        });

        it('should apply status when status option is chosen', () => {
            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0),
                    new SelectChoiceResponseMessage([ 'Apply Status' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'choice-attacker'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('choice-attacker-0', { fire: 1 }),
                ),
            });

            // Poison ticks at end of turn (checkupPhase), so 10 damage is expected
            expect(state.field.creatures[1][0].damageTaken).to.equal(10, 'Should deal only poison tick damage, not attack damage');
            expect(state.statusEffects.activeStatusEffects[1]).to.have.length(1, 'Should apply a status');
            expect(state.statusEffects.activeStatusEffects[1][0].type).to.equal('poison', 'Should apply poison');
        });
    });

    describe('wrapped choice continuation', () => {
        it('should continue resolving effects after a choice branch', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'wrapped-choice-supporter': {
                        templateId: 'wrapped-choice-supporter',
                        name: 'Wrapped Choice Supporter',
                        effects: [
                            {
                                type: 'choice-delegation',
                                choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Draw 2', value: 'Draw 2' }, { name: 'Heal 20', value: 'Heal 20' }] },
                                options: [
                                    {
                                        name: 'Draw 2',
                                        effects: [{
                                            type: 'draw',
                                            amount: { type: 'constant', value: 2 },
                                        }],
                                    },
                                    {
                                        name: 'Heal 20',
                                        effects: [{
                                            type: 'hp',
                                            amount: { type: 'constant', value: 20 },
                                            target: { type: 'fixed', player: 'self', position: 'active' },
                                            operation: 'heal',
                                        }],
                                    },
                                ],
                            },
                            {
                                type: 'draw',
                                amount: { type: 'constant', value: 1 },
                            },
                        ],
                    },
                },
            });

            const { state, getExecutedCount } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('wrapped-choice-supporter', 'supporter'),
                    new SelectChoiceResponseMessage([ 'Draw 2' ]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withDamage('basic-creature-0', 30),
                    StateBuilder.withHand(0, [{ templateId: 'wrapped-choice-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, Array(6).fill({ templateId: 'basic-creature', type: 'creature' })),
                ),
            });

            expect(getExecutedCount()).to.equal(2, 'Both the play and the choice should be accepted');
            expect(state.hand[0].length).to.equal(3, 'Should resolve selected branch and then continue with trailing effects');
            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should not heal when Draw 2 is chosen');
        });

        it('should continue after a selected branch that requires target selection', () => {
            const testRepository = new MockCardRepository({
                creatures: {
                    'lightning-bench': {
                        templateId: 'lightning-bench',
                        name: 'Lightning Bench',
                        maxHp: 70,
                        type: 'lightning',
                        retreatCost: 1,
                        attacks: [{ name: 'Spark', damage: 10, energyRequirements: [{ type: 'lightning', amount: 1 }] }],
                    },
                },
                items: {
                    'wrapped-choice-item': {
                        templateId: 'wrapped-choice-item',
                        name: 'Wrapped Choice Item',
                        effects: [
                            {
                                type: 'choice-delegation',
                                choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Attach Lightning', value: 'Attach Lightning' }, { name: 'Do Nothing', value: 'Do Nothing' }] },
                                options: [
                                    {
                                        name: 'Attach Lightning',
                                        effects: [{
                                            type: 'energy-attach',
                                            energyType: 'lightning',
                                            amount: { type: 'constant', value: 1 },
                                            target: {
                                                type: 'single-choice',
                                                chooser: 'self',
                                                criteria: {
                                                    player: 'self',
                                                    location: 'field',
                                                    position: 'bench',
                                                    fieldCriteria: { cardCriteria: { isType: 'lightning' }},
                                                },
                                            },
                                        }],
                                    },
                                    {
                                        name: 'Do Nothing',
                                        effects: [],
                                    },
                                ],
                            },
                            {
                                type: 'draw',
                                amount: { type: 'constant', value: 1 },
                            },
                        ],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('wrapped-choice-item', 'item'),
                    new SelectChoiceResponseMessage([ 'Attach Lightning' ]),
                    new SelectTargetResponseMessage([{ playerId: 0, fieldIndex: 2 }]),
                ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'lightning-bench', 'lightning-bench' ]),
                    StateBuilder.withHand(0, [{ templateId: 'wrapped-choice-item', type: 'item' }]),
                    StateBuilder.withDeck(0, Array(2).fill({ templateId: 'basic-creature', type: 'creature' })),
                ),
            });

            expect(state.energy.attachedEnergyByInstance['lightning-bench-0-1']?.lightning).to.equal(1, 'Should resolve selected target in wrapped choice branch');
            expect(state.hand[0].length).to.equal(1, 'Should continue and resolve trailing draw effect after target selection');
        });
    });
});

describe('Selection by the opponent', () => {
    const repository = new MockCardRepository({
        supporters: {
            'their-choice': {
                templateId: 'their-choice',
                name: 'Their Choice',
                effects: [{
                    type: 'choice-delegation',
                    choice: { type: 'single-choice', chooser: 'opponent', choices: [{ name: 'One', value: 'One' }, { name: 'Two', value: 'Two' }] },
                    options: [
                        { name: 'One', effects: [{ type: 'draw', amount: { type: 'constant', value: 1 }}] },
                        { name: 'Two', effects: [{ type: 'draw', amount: { type: 'constant', value: 2 }}] },
                    ],
                }],
            },
        },
    });

    const setup = (card: string) => StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature', 'tank-creature' ]),
        StateBuilder.withHand(0, [{ templateId: card, type: 'supporter' }]),
        StateBuilder.withDeck(0, Array(5).fill({ templateId: 'basic-creature' })),
    );

    it('asks the opponent to make a choice that is theirs', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('their-choice', 'supporter') ],
            customRepository: repository,
            stateCustomizer: setup('their-choice'),
        });
        const { state: chosen } = runTestGame({
            actions: [ new SelectChoiceResponseMessage([ 'Two' ]) ],
            customRepository: repository,
            resumeFrom: state,
            playerPosition: 1,
        });

        expect(chosen.hand[0]).to.have.length(2);
    });
});

describe('Offering only options that can apply', () => {
    const repository = new MockCardRepository({
        items: {
            'tool-or-stadium-discard': {
                templateId: 'tool-or-stadium-discard',
                name: 'Tool Or Stadium Discard',
                effects: [{
                    type: 'choice-delegation',
                    choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Discard Tool', value: 'Discard Tool' }, { name: 'Discard Stadium', value: 'Discard Stadium' }] },
                    options: [
                        {
                            name: 'Discard Tool',
                            effects: [{
                                type: 'tool-discard',
                                target: { type: 'single-choice', chooser: 'self', criteria: { player: 'either', location: 'field', fieldCriteria: { hasTool: true }}},
                            }],
                        },
                        {
                            name: 'Discard Stadium',
                            effects: [{ type: 'stadium-discard' }],
                        },
                    ],
                }],
            },
        },
    });

    const setup = (...customizers: Parameters<typeof StateBuilder.combine>) => StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withHand(0, [{ templateId: 'tool-or-stadium-discard', type: 'item' }]),
        ...customizers,
    );

    it('discards the tool without asking when only a tool is in play', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('tool-or-stadium-discard', 'item') ],
            customRepository: repository,
            stateCustomizer: setup(StateBuilder.withTool('basic-creature-1', 'test-tool')),
        });

        expect(getExecutedCount()).to.equal(1);
        expect(state.turnState.pendingSelection).to.be.undefined;
        expect(state.tools.attachedTools['basic-creature-1']).to.be.undefined;
        expect(state.discard[1].some(card => card.type === 'tool')).to.be.true;
    });

    it('discards the stadium without asking when only a stadium is in play', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('tool-or-stadium-discard', 'item') ],
            customRepository: repository,
            stateCustomizer: setup(StateBuilder.withStadium('basic-stadium', 1)),
        });

        expect(getExecutedCount()).to.equal(1);
        expect(state.turnState.pendingSelection).to.be.undefined;
        expect(state.stadium.activeStadium).to.be.undefined;
        expect(state.discard[1].some(card => card.templateId === 'basic-stadium')).to.be.true;
    });

    it('offers both options when a tool and a stadium are in play', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('tool-or-stadium-discard', 'item') ],
            customRepository: repository,
            stateCustomizer: setup(
                StateBuilder.withTool('basic-creature-1', 'test-tool'),
                StateBuilder.withStadium('basic-stadium', 1),
            ),
        });

        const pendingSelection = state.turnState.pendingSelection;
        expect(pendingSelection?.selectionType).to.equal('choice');
        if (pendingSelection?.selectionType === 'choice') {
            expect(pendingSelection.choices.map(choice => choice.value)).to.deep.equal([ 'Discard Tool', 'Discard Stadium' ]);
        }

        const { state: chosen } = runTestGame({
            actions: [ new SelectChoiceResponseMessage([ 'Discard Stadium' ]) ],
            customRepository: repository,
            resumeFrom: state,
        });

        expect(chosen.stadium.activeStadium).to.be.undefined;
        expect(chosen.discard[1].some(card => card.templateId === 'basic-stadium')).to.be.true;
        expect(chosen.tools.attachedTools['basic-creature-1']).to.not.be.undefined;
    });

    it('cannot be played when neither a tool nor a stadium is in play', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ expectRejected(new PlayCardResponseMessage('tool-or-stadium-discard', 'item'), 'Item effects cannot be applied') ],
            customRepository: repository,
            stateCustomizer: setup(),
        });

        expect(getExecutedCount()).to.equal(0);
        expect(state.hand[0].some(card => card.templateId === 'tool-or-stadium-discard')).to.be.true;
    });
});
