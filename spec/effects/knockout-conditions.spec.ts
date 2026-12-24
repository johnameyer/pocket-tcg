import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../../src/controllers/controllers.js';
import { AttackResponseMessage, EndTurnResponseMessage, SelectActiveCardResponseMessage } from '../../src/messages/response/index.js';
import { ToolData } from '../../src/repository/card-types.js';
import { DamageSource } from '../../src/repository/damage-source-types.js';
import { creatureCard, constant, testCreature } from '../helpers/card-fixtures.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository, MockRepositoryExtensions } from '../mock-repository.js';
import { ScriptedResponse } from '../../src/testing/scripted-responses.js';


const cards: MockRepositoryExtensions = {
    creatures: {
        attacker: testCreature('attacker', { maxHp: 200, attacks: [{ name: 'Strike', damage: 20, energyRequirements: [] }] }),
        sturdy: testCreature('sturdy', { maxHp: 200 }),
        fragile: testCreature('fragile', { maxHp: 20 }),
        weak: testCreature('weak', { maxHp: 20, attacks: [{ name: 'Strike', damage: 20, energyRequirements: [] }] }),
        // Hurts itself with its own attack until it is Knocked Out
        recoiler: testCreature('recoiler', {
            maxHp: 20,
            attacks: [{
                name: 'Recoil',
                damage: 10,
                energyRequirements: [],
                effects: [{ type: 'hp', operation: 'damage', amount: constant(20), target: { type: 'fixed', player: 'self', position: 'active' }}],
            }],
        }),
    },
    tools: {
        // Hurts a creature that damages its holder
        thorns: {
            templateId: 'thorns',
            name: 'Thorns',
            trigger: { type: 'damaged' },
            effects: [{ type: 'hp', operation: 'damage', amount: constant(500), target: { type: 'contextual', reference: 'attacker' }}],
        },
    },
};

/** The tool under test: draws a card when its creature is Knocked Out by one of the given sources, or by any when none are given */
const drawOnKnockout = (damageSources?: DamageSource[]): ToolData => ({
    templateId: 'draw-on-knockout',
    name: 'Draw On Knockout',
    trigger: { type: 'before-knockout', damageSources },
    effects: [{ type: 'draw', amount: constant(1) }],
});

type Scenario = {
    /** The player holding the tool, on the creature with this instance id */
    holder: number;
    toolOn: string;
    actions: ScriptedResponse[];
    setup: Array<(state: ControllerState<Controllers>) => void>;
};

/** How many more cards the holder has because of the tool: their hand against the same game without the tool */
const cardsDrawnByTool = (scenario: Scenario, damageSources?: DamageSource[]) => {
    const play = (tool?: ToolData) => runTestGame({
        actions: scenario.actions,
        customRepository: new MockCardRepository({ ...cards, tools: { ...cards.tools, ...tool && { [tool.templateId]: tool }}}),
        stateCustomizer: StateBuilder.combine(
            ...scenario.setup,
            StateBuilder.withDeck(scenario.holder, Array(10).fill(creatureCard('sturdy'))),
            ...tool ? [ StateBuilder.withTool(scenario.toolOn, tool.templateId) ] : [],
        ),
    }).state.hand[scenario.holder].length;
    return play(drawOnKnockout(damageSources)) - play();
};

describe('Knockout conditions on the before-knockout trigger', () => {
    const attackKnocksOutOpponent: Scenario = {
        holder: 1,
        toolOn: 'fragile-1',
        actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
        setup: [ StateBuilder.withCreatures(0, 'attacker'), StateBuilder.withCreatures(1, 'fragile', [ 'sturdy' ]) ],
    };
    const poisonKnocksOutHolder: Scenario = {
        holder: 1,
        toolOn: 'fragile-1',
        actions: [ new EndTurnResponseMessage(), new SelectActiveCardResponseMessage(0) ],
        setup: [
            StateBuilder.withCreatures(0, 'attacker'),
            StateBuilder.withCreatures(1, 'fragile', [ 'sturdy' ]),
            StateBuilder.withDamage('fragile-1', 10),
            StateBuilder.withStatusEffect(1, 'poison'),
        ],
    };
    // The attacker is Knocked Out by the damage a tool does to it as it attacks, not by its own or the opponent's attack
    const effectKnocksOutHolder: Scenario = {
        holder: 0,
        toolOn: 'weak-0',
        actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
        setup: [
            StateBuilder.withCreatures(0, 'weak', [ 'sturdy' ]),
            StateBuilder.withCreatures(1, 'sturdy'),
            StateBuilder.withTool('sturdy-1', 'thorns'),
        ],
    };
    const recoilKnocksOutHolder: Scenario = {
        holder: 0,
        toolOn: 'recoiler-0',
        actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
        setup: [ StateBuilder.withCreatures(0, 'recoiler', [ 'sturdy' ]), StateBuilder.withCreatures(1, 'sturdy') ],
    };

    it('fires for a Knock Out by an opposing attack when attacks are listed', () => {
        expect(cardsDrawnByTool(attackKnocksOutOpponent, [ 'attack' ])).to.equal(1);
    });

    it('does not fire for a Knock Out by poison when only attacks are listed', () => {
        expect(cardsDrawnByTool(poisonKnocksOutHolder, [ 'attack' ])).to.equal(0);
    });

    it('does not fire for a Knock Out by damage from another card\'s effect when only attacks are listed', () => {
        expect(cardsDrawnByTool(effectKnocksOutHolder, [ 'attack' ])).to.equal(0);
    });

    it('does not fire for a Knock Out by recoil from the creature\'s own attack when only attacks are listed', () => {
        expect(cardsDrawnByTool(recoilKnocksOutHolder, [ 'attack' ])).to.equal(0);
    });

    it('fires for the listed sources only', () => {
        expect(cardsDrawnByTool(poisonKnocksOutHolder, [ 'status' ])).to.equal(1);
        expect(cardsDrawnByTool(effectKnocksOutHolder, [ 'status' ])).to.equal(0);
        expect(cardsDrawnByTool(effectKnocksOutHolder, [ 'effect' ])).to.equal(1);
        expect(cardsDrawnByTool(recoilKnocksOutHolder, [ 'effect' ])).to.equal(0);
        expect(cardsDrawnByTool(recoilKnocksOutHolder, [ 'effect', 'self' ])).to.equal(1);
    });

    it('fires for any Knock Out when no sources are given', () => {
        expect(cardsDrawnByTool(attackKnocksOutOpponent)).to.equal(1);
        expect(cardsDrawnByTool(poisonKnocksOutHolder)).to.equal(1);
        expect(cardsDrawnByTool(effectKnocksOutHolder)).to.equal(1);
        expect(cardsDrawnByTool(recoilKnocksOutHolder)).to.equal(1);
    });

    it('does not fire for the tool of the player whose creature did the knocking out', () => {
        expect(cardsDrawnByTool({ ...attackKnocksOutOpponent, holder: 0, toolOn: 'attacker-0' }, [ 'attack' ])).to.equal(0);
    });
});

describe('Lucky Egg', () => {
    // "If the Pokemon this card is attached to is Knocked Out by damage from an attack from your opponent's Pokemon, draw cards until you have 5 cards in your hand."
    const luckyEgg: ToolData = {
        templateId: 'lucky-egg',
        name: 'Lucky Egg',
        trigger: { type: 'before-knockout', damageSources: [ 'attack' ] },
        effects: [{ type: 'draw', amount: { type: 'hand-shortfall', size: 5, playerContext: 'self' }}],
    };
    const repositoryWithEgg = new MockCardRepository({ ...cards, tools: { ...cards.tools, 'lucky-egg': luckyEgg }});

    // Player 1's turn follows the Knock Out, and they draw for it
    const turnDraw = 1;

    /** The state once player 1's creature, holding a Lucky Egg, has been Knocked Out by the given turn, from the given hand and deck sizes */
    const afterKnockout = (actions: ScriptedResponse[], setup: Array<(state: ControllerState<Controllers>) => void>, handSize: number, deckSize = 10) => runTestGame({
        actions,
        customRepository: repositoryWithEgg,
        stateCustomizer: StateBuilder.combine(
            ...setup,
            StateBuilder.withTool('fragile-1', 'lucky-egg'),
            StateBuilder.withHand(1, Array(handSize).fill(creatureCard('sturdy'))),
            StateBuilder.withDeck(1, Array(deckSize).fill(creatureCard('sturdy'))),
        ),
    }).state;
    const knockedOutByAttack = (handSize: number, deckSize?: number) => afterKnockout(
        [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
        [ StateBuilder.withCreatures(0, 'attacker'), StateBuilder.withCreatures(1, 'fragile', [ 'sturdy' ]) ],
        handSize,
        deckSize,
    );

    it('draws until the hand has 5 cards when its creature is Knocked Out by an opposing attack', () => {
        const state = knockedOutByAttack(2);
        expect(state.hand[1].length - turnDraw).to.equal(5);
        expect(state.deck[1].length + turnDraw).to.equal(7);
    });

    it('draws a whole hand from an empty one', () => {
        expect(knockedOutByAttack(0).hand[1].length - turnDraw).to.equal(5);
    });

    it('draws nothing when the hand already has 5 cards', () => {
        const state = knockedOutByAttack(5);
        expect(state.hand[1].length - turnDraw).to.equal(5);
        expect(state.deck[1].length + turnDraw).to.equal(10);
    });

    it('draws nothing when the hand has more than 5 cards', () => {
        const state = knockedOutByAttack(8);
        expect(state.hand[1].length - turnDraw).to.equal(8);
        expect(state.deck[1].length + turnDraw).to.equal(10);
    });

    it('draws what the deck has when it runs short', () => {
        // With the deck then empty there is no draw for the turn either
        const state = knockedOutByAttack(2, 1);
        expect(state.hand[1].length).to.equal(3);
        expect(state.deck[1].length).to.equal(0);
    });

    it('does nothing when its creature is Knocked Out by poison', () => {
        const state = afterKnockout(
            [ new EndTurnResponseMessage(), new SelectActiveCardResponseMessage(0) ],
            [
                StateBuilder.withCreatures(0, 'attacker'),
                StateBuilder.withCreatures(1, 'fragile', [ 'sturdy' ]),
                StateBuilder.withDamage('fragile-1', 10),
                StateBuilder.withStatusEffect(1, 'poison'),
            ],
            2,
        );
        expect(state.hand[1].length - turnDraw).to.equal(2);
    });

    it('does nothing when its creature is Knocked Out by damage from another card\'s effect', () => {
        const state = runTestGame({
            actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
            customRepository: repositoryWithEgg,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'weak', [ 'sturdy' ]),
                StateBuilder.withCreatures(1, 'sturdy'),
                StateBuilder.withTool('sturdy-1', 'thorns'),
                StateBuilder.withTool('weak-0', 'lucky-egg'),
                StateBuilder.withHand(0, [ creatureCard('sturdy') ]),
                StateBuilder.withDeck(0, Array(10).fill(creatureCard('sturdy'))),
            ),
        }).state;
        expect(state.hand[0].length).to.equal(1);
    });

    it('does nothing when its creature is Knocked Out by recoil from its own attack', () => {
        const state = runTestGame({
            actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
            customRepository: repositoryWithEgg,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'recoiler', [ 'sturdy' ]),
                StateBuilder.withCreatures(1, 'sturdy'),
                StateBuilder.withTool('recoiler-0', 'lucky-egg'),
                StateBuilder.withHand(0, [ creatureCard('sturdy') ]),
                StateBuilder.withDeck(0, Array(10).fill(creatureCard('sturdy'))),
            ),
        }).state;
        expect(state.hand[0].length).to.equal(1);
    });

    it('does nothing for the Lucky Egg of the player whose creature did the knocking out', () => {
        const state = runTestGame({
            actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
            customRepository: repositoryWithEgg,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'attacker'),
                StateBuilder.withCreatures(1, 'fragile', [ 'sturdy' ]),
                StateBuilder.withTool('attacker-0', 'lucky-egg'),
                StateBuilder.withHand(0, [ creatureCard('sturdy') ]),
                StateBuilder.withDeck(0, Array(10).fill(creatureCard('sturdy'))),
            ),
        }).state;
        expect(state.hand[0].length).to.equal(1);
    });
});
