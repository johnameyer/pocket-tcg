import { expect } from 'chai';
import { runTestGame } from '../helpers/test-helpers.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { EvolveResponseMessage } from '../../src/messages/response/evolve-response-message.js';
import { PlayCardResponseMessage } from '../../src/messages/response/play-card-response-message.js';
import { MockCardRepository } from '../mock-repository.js';
import { EvolutionSkipEffect } from '../../src/repository/effect-types.js';
import { CreatureAbility } from '../../src/repository/card-types.js';
import { Effect } from '../../src/repository/effect-types.js';
import { getCurrentTemplateId } from '../../src/utils/field-card-utils.js';
import { constant, creatureCard, damageOn, itemCard, testCreature } from '../helpers/card-fixtures.js';

/*
 * `on-evolution` fires once when a card is played from hand onto another of the player's Pokemon to evolve it
 * (normal evolve, and Rare Candy-style evolution-skip, which also plays the Stage 2 from hand).
 * It does not fire when the card enters play any other way, nor for effect-driven evolution (pull-evolution),
 * where the card comes from the deck rather than being played from hand.
 */
describe('On Evolution Trigger', () => {
    const healSelf = (amount: number): Effect<never>[] => [{
        type: 'hp',
        amount: constant(amount),
        target: { type: 'fixed', player: 'self', position: 'source' },
        operation: 'heal',
    }];
    const onEvolutionHeal: CreatureAbility = { name: 'Evolve Heal', trigger: { type: 'on-evolution' }, effects: healSelf(20) };
    const onEvolutionHurt: CreatureAbility = {
        name: 'Evolve Hurt',
        trigger: { type: 'on-evolution' },
        effects: [{ type: 'hp', amount: constant(10), target: { type: 'fixed', player: 'self', position: 'source' }, operation: 'damage' }],
    };

    const fieldBase: EvolutionSkipEffect['fieldBase'] = { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field' }};
    const handEvolution: EvolutionSkipEffect['handEvolution'] = { type: 'single-choice', chooser: 'self', player: 'self', location: 'hand', criteria: { cardType: 'creature' }};

    const repository = new MockCardRepository({
        creatures: {
            'basic-creature': testCreature('basic-creature'),
            'stage1-healer': testCreature('stage1-healer', { previousStageName: 'Basic Creature', ability: onEvolutionHeal }),
            'stage1-hurter': testCreature('stage1-hurter', { previousStageName: 'Basic Creature', ability: onEvolutionHurt }),
            'stage2-healer': testCreature('stage2-healer', { previousStageName: 'Stage1 Healer', ability: onEvolutionHeal }),
            'basic-hurter': testCreature('basic-hurter', { ability: onEvolutionHurt }),
        },
        items: {
            'rare-candy': { templateId: 'rare-candy', name: 'Rare Candy', effects: [{ type: 'evolution-skip', fieldBase, handEvolution }] },
            'bench-puller': {
                templateId: 'bench-puller',
                name: 'Bench Puller',
                effects: [{ type: 'pull-to-bench', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', names: [ 'Basic Hurter' ] }, count: 1 }}],
            },
            'evolution-puller': {
                templateId: 'evolution-puller',
                name: 'Evolution Puller',
                effects: [{ type: 'pull-evolution', target: { type: 'fixed', player: 'self', position: 'active' }}],
            },
        },
    });

    it('fires once when the card is played from hand to evolve (effect runs exactly once)', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('stage1-healer', 0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ creatureCard('stage1-healer') ]),
                StateBuilder.withDamage('basic-creature-0', 50),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('stage1-healer');
        expect(damageOn(state, 0)).to.equal(30, 'Healed 20 exactly once');
    });

    it('fires for a benched creature that evolves', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('stage1-healer', 1) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ creatureCard('stage1-healer') ]),
                StateBuilder.withDamage('basic-creature-0-0', 50),
            ),
        });

        expect(damageOn(state, 0, 1)).to.equal(30);
    });

    it('fires again for a second creature evolved the same turn (once per evolution, not once per turn)', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('stage1-healer', 0), new EvolveResponseMessage('stage1-healer', 1) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ creatureCard('stage1-healer'), creatureCard('stage1-healer') ]),
                StateBuilder.withDamage('basic-creature-0', 50),
                StateBuilder.withDamage('basic-creature-0-0', 50),
            ),
        });

        expect(damageOn(state, 0, 0)).to.equal(30);
        expect(damageOn(state, 0, 1)).to.equal(30);
    });

    it('does not fire when the card is played from hand to the Bench', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('basic-hurter', 'creature') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ creatureCard('basic-hurter') ]),
            ),
        });

        expect(state.field.creatures[0]).to.have.length(2, 'The card entered the Bench');
        expect(damageOn(state, 0, 1)).to.equal(0);
    });

    it('does not fire when an effect puts the card on the Bench (pull-to-bench)', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('bench-puller', 'item') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ itemCard('bench-puller') ]),
                StateBuilder.withDeck(0, [ creatureCard('basic-hurter') ]),
            ),
        });

        expect(state.field.creatures[0]).to.have.length(2, 'The card was put on the Bench');
        expect(damageOn(state, 0, 1)).to.equal(0);
    });

    it('does not fire for effect-driven evolution (pull-evolution): the card is not played from hand', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('evolution-puller', 'item') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ itemCard('evolution-puller') ]),
                StateBuilder.withDeck(0, [ creatureCard('stage1-hurter') ]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('stage1-hurter', 'The evolution happened');
        expect(damageOn(state, 0)).to.equal(0, 'on-evolution did not fire');
    });

    it('fires for Rare Candy-style evolution-skip, once, because the Stage 2 is played from hand', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('rare-candy', 'item') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withHand(0, [ itemCard('rare-candy'), creatureCard('stage2-healer') ]),
                StateBuilder.withDamage('basic-creature-0', 50),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('stage2-healer');
        expect(damageOn(state, 0)).to.equal(30, 'Healed 20 exactly once');
    });

    it('does not fire for the opponent\'s creatures when the player evolves', () => {
        const { state } = runTestGame({
            actions: [ new EvolveResponseMessage('stage1-healer', 0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'stage1-hurter'),
                StateBuilder.withHand(0, [ creatureCard('stage1-healer') ]),
            ),
        });

        expect(damageOn(state, 1)).to.equal(0, 'Opponent creature with an on-evolution ability is unaffected');
    });
});
