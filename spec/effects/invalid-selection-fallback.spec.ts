import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../../src/controllers/controllers.js';
import { PlayCardResponseMessage, SelectCardResponseMessage, SelectChoiceResponseMessage, SelectEnergyResponseMessage, SelectTargetResponseMessage } from '../../src/messages/response/index.js';
import { ResponseMessage } from '../../src/messages/response-message.js';
import { PendingSelection } from '../../src/effects/pending-selection-types.js';
import { defaultCardSelection, defaultChoiceSelection, defaultEnergySelection, defaultTargetSelection } from '../../src/effects/default-selection.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';
import { creatureCard, itemCard } from '../helpers/card-fixtures.js';

const supporter = (templateId: string) => ({ templateId, type: 'supporter' as const });

const repository = new MockCardRepository({
    supporters: {
        'heal-chosen': {
            templateId: 'heal-chosen',
            name: 'Heal Chosen',
            effects: [{
                type: 'hp',
                operation: 'heal',
                amount: { type: 'constant', value: 20 },
                target: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field' }},
            }],
        },
        'discard-from-hand': {
            templateId: 'discard-from-hand',
            name: 'Discard From Hand',
            effects: [{
                type: 'move-cards',
                source: { type: 'multi-choice', chooser: 'self', player: 'self', location: 'hand', count: 2 },
                destination: { location: 'discard' },
            }],
        },
        'move-bench-energy': {
            templateId: 'move-bench-energy',
            name: 'Move Bench Energy',
            effects: [{
                type: 'energy-transfer',
                source: {
                    type: 'field',
                    fieldTarget: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', position: 'bench' }},
                    criteria: { energyTypes: [ 'fire', 'water' ] },
                    count: 1,
                },
                target: { type: 'fixed', player: 'self', position: 'active' },
            }],
        },
        'choose-effect': {
            templateId: 'choose-effect',
            name: 'Choose Effect',
            effects: [{
                type: 'choice-delegation',
                choice: { type: 'single-choice', chooser: 'self', choices: [{ name: 'Draw 2', value: 'Draw 2' }, { name: 'Heal 20', value: 'Heal 20' }] },
                options: [
                    { name: 'Draw 2', effects: [{ type: 'draw', amount: { type: 'constant', value: 2 }}] },
                    { name: 'Heal 20', effects: [{ type: 'hp', operation: 'heal', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'active' }}] },
                ],
            }],
        },
    },
});

const ownField = StateBuilder.combine(
    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'high-hp-creature' ]),
    StateBuilder.withDamage('basic-creature-0', 30),
    StateBuilder.withDamage('basic-creature-0-0', 30),
    StateBuilder.withDamage('high-hp-creature-0-1', 30),
);

/** What each kind of selection is set up with, the response that asks for something other than what is offered, and how it should resolve by default */
const scenarios = {
    target: {
        card: 'heal-chosen',
        setup: StateBuilder.combine(ownField, StateBuilder.withHand(0, [ supporter('heal-chosen') ])),
        invalid: (): ResponseMessage => new SelectTargetResponseMessage([{ playerId: 0, fieldIndex: 7 }]),
        reason: 'Invalid target selection',
        emptyOptions: (pending: PendingSelection) => {
            if (pending.selectionType === 'field') {
                pending.availableTargets = [];
            }
        },
    },
    energy: {
        card: 'move-bench-energy',
        setup: StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'high-hp-creature' ]),
            StateBuilder.withHand(0, [ supporter('move-bench-energy') ]),
            StateBuilder.withEnergy('basic-creature-0-0', { fire: 1 }),
            StateBuilder.withEnergy('high-hp-creature-0-1', { water: 1 }),
        ),
        invalid: (): ResponseMessage => new SelectEnergyResponseMessage([{ playerId: 0, fieldIndex: 2, energyType: 'fire' }]),
        reason: 'Invalid energy selection',
        emptyOptions: (pending: PendingSelection) => {
            if (pending.selectionType === 'energy') {
                pending.availableEnergy = [];
            }
        },
    },
    card: {
        card: 'discard-from-hand',
        setup: StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withHand(0, [ supporter('discard-from-hand'), creatureCard('basic-creature'), itemCard('basic-item'), itemCard('basic-item') ]),
        ),
        invalid: (): ResponseMessage => new SelectCardResponseMessage([ 'basic-item' ]),
        reason: 'Invalid card selection',
        emptyOptions: (pending: PendingSelection) => {
            if (pending.selectionType === 'card') {
                pending.availableCards = [];
            }
        },
    },
    choice: {
        card: 'choose-effect',
        setup: StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withDamage('basic-creature-0', 30),
            StateBuilder.withHand(0, [ supporter('choose-effect') ]),
            StateBuilder.withDeck(0, Array(5).fill(creatureCard('basic-creature'))),
        ),
        invalid: (): ResponseMessage => new SelectChoiceResponseMessage([ 'Not an offered choice' ]),
        reason: 'Invalid choice selection',
        emptyOptions: (pending: PendingSelection) => {
            if (pending.selectionType === 'choice') {
                pending.choices = [];
            }
        },
    },
};

/** Plays the supporter that asks for a selection, then answers it with the given response */
const answerWith = (
    scenario: typeof scenarios[keyof typeof scenarios],
    response: ResponseMessage | undefined,
    { chooser = 0, emptyOptions = false }: { chooser?: number; emptyOptions?: boolean } = {},
) => {
    const { state: asked } = runTestGame({
        actions: [ new PlayCardResponseMessage(scenario.card, 'supporter') ],
        customRepository: repository,
        stateCustomizer: scenario.setup,
    });
    expect(asked.turnState.pendingSelection, 'the card should ask for a selection').to.not.be.undefined;

    const customizeSelection = (state: ControllerState<Controllers>) => {
        const pending = state.turnState.pendingSelection!;
        pending.playerId = chooser;
        state.waiting.waiting = [ chooser ];
        if (emptyOptions) {
            scenario.emptyOptions(pending);
        }
    };
    return runTestGame({
        actions: response ? [ expectRejected(response, scenario.reason) ] : [],
        customRepository: repository,
        resumeFrom: asked,
        stateCustomizer: customizeSelection,
        playerPosition: chooser,
    }).state;
};

describe('Invalid selection fallback', () => {
    describe('with a valid default', () => {
        it('resolves an invalid target selection with the first offered target', () => {
            const state = answerWith(scenarios.target, scenarios.target.invalid());

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.field.creatures[0].map(creature => creature.damageTaken)).to.deep.equal([ 10, 30, 30 ], 'The active creature should be healed');
            expect(state.turn).to.equal(0, 'The turn should go on');
        });

        it('resolves an invalid energy selection with the first offered option', () => {
            const state = answerWith(scenarios.energy, scenarios.energy.invalid());

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.energy.attachedEnergyByInstance['basic-creature-0-0'].fire).to.equal(0, 'The first bench creature should give up its energy');
            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].fire).to.equal(1, 'The active creature should receive it');
            expect(state.energy.attachedEnergyByInstance['high-hp-creature-0-1'].water).to.equal(1, 'The creature the response named should be untouched');
        });

        it('resolves an invalid card selection with the first offered cards', () => {
            const state = answerWith(scenarios.card, scenarios.card.invalid());

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'basic-item' ], 'The first two cards should be discarded');
        });

        it('resolves an invalid choice selection with the first offered choice', () => {
            const state = answerWith(scenarios.choice, scenarios.choice.invalid());

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.hand[0].length).to.equal(2, 'The first choice, drawing two, should apply');
            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'The second choice should not apply');
        });

        it('leaves a valid selection as it was', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('choose-effect', 'supporter'),
                    new SelectChoiceResponseMessage([ 'Heal 20' ]),
                ],
                customRepository: repository,
                stateCustomizer: scenarios.choice.setup,
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(10);
            expect(state.hand[0].length).to.equal(0);
        });
    });

    describe('without a valid default', () => {
        for (const [ kind, scenario ] of Object.entries(scenarios)) {
            it(`forfeits the turn of the player who made an invalid ${kind} selection`, () => {
                const state = answerWith(scenario, scenario.invalid(), { emptyOptions: true });

                expect(state.turnState.pendingSelection).to.be.undefined;
                expect(state.turn).to.equal(1, 'The turn should end');
            });

            it(`does not end the active player's turn when the opponent made an invalid ${kind} selection`, () => {
                const state = answerWith(scenario, scenario.invalid(), { emptyOptions: true, chooser: 1 });

                expect(state.turnState.pendingSelection).to.be.undefined;
                expect(state.turn).to.equal(0, 'The active player should keep their turn');
            });
        }
    });

    describe('default selections', () => {
        const base = { effect: { type: 'draw' as const, amount: { type: 'constant' as const, value: 1 }}, originalContext: { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test', cardType: 'supporter' as const }, playerId: 0 };
        const targets = [ 0, 1, 2 ].map(fieldIndex => ({ playerId: 1, fieldIndex, name: 'Creature', hp: 50, position: fieldIndex === 0 ? 'active' as const : 'bench' as const }));
        const energyOption = (fieldIndex: number) => ({ playerId: 0, fieldIndex, location: 'field' as const, availableEnergy: { fire: 1 }, displayName: 'Creature' });

        it('takes the first targets up to the count', () => {
            const selection = defaultTargetSelection({ ...base, selectionType: 'field', count: 2, availableTargets: targets });

            expect(selection?.targets).to.deep.equal([{ playerId: 1, fieldIndex: 0 }, { playerId: 1, fieldIndex: 1 }]);
        });

        it('takes fewer targets than the count when the minimum allows it', () => {
            const selection = defaultTargetSelection({ ...base, selectionType: 'field', count: 3, minTargets: 1, availableTargets: targets.slice(0, 2) });

            expect(selection?.targets.length).to.equal(2);
        });

        it('has no default when there are fewer targets than the minimum', () => {
            expect(defaultTargetSelection({ ...base, selectionType: 'field', count: 3, availableTargets: targets.slice(0, 2) })).to.be.undefined;
        });

        it('repeats the offered targets when repeats are allowed', () => {
            const selection = defaultTargetSelection({ ...base, selectionType: 'field', count: 3, allowRepeats: true, availableTargets: targets.slice(0, 2) });

            expect(selection?.targets.map(target => target.fieldIndex)).to.deep.equal([ 0, 1, 0 ]);
        });

        it('takes the first energy options, keeping the energy type of a type option', () => {
            const selection = defaultEnergySelection({ ...base, selectionType: 'energy', count: 1, availableEnergy: [{ ...energyOption(1), energyType: 'fire' }, energyOption(2) ] });

            expect(selection?.selectedTargets).to.deep.equal([{ playerId: 0, fieldIndex: 1, energyType: 'fire' }]);
        });

        it('has no default for energy when there are fewer options than the count', () => {
            expect(defaultEnergySelection({ ...base, selectionType: 'energy', count: 2, availableEnergy: [ energyOption(1) ] })).to.be.undefined;
        });

        it('only takes cards of the required type', () => {
            const available = [ creatureCard('basic-creature'), itemCard('basic-item') ].map((card, index) => ({ ...card, instanceId: `card-${index}` }));
            const selection = defaultCardSelection({ ...base, selectionType: 'card', location: 'hand', ownerId: 0, count: 1, minCount: 1, maxCount: 1, cardType: 'item', availableCards: available });

            expect(selection?.cardTemplateIds).to.deep.equal([ 'basic-item' ]);
        });

        it('has no default for cards when no card of the required type is offered', () => {
            const available = [{ ...creatureCard('basic-creature'), instanceId: 'card-0' }];

            expect(defaultCardSelection({ ...base, selectionType: 'card', location: 'hand', ownerId: 0, count: 1, minCount: 1, maxCount: 1, cardType: 'item', availableCards: available })).to.be.undefined;
        });

        it('takes the first choices up to the count', () => {
            const choices = [ 'a', 'b', 'c' ].map(value => ({ name: value, value }));

            expect(defaultChoiceSelection({ ...base, selectionType: 'choice', count: 2, choices })?.choiceValues).to.deep.equal([ 'a', 'b' ]);
        });

        it('has no default for a selection of another kind', () => {
            expect(defaultChoiceSelection({ ...base, selectionType: 'field', count: 1, availableTargets: targets })).to.be.undefined;
        });
    });
});
