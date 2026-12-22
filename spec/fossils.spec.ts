import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { EvolveResponseMessage } from '../src/messages/response/evolve-response-message.js';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { RetreatResponseMessage } from '../src/messages/response/retreat-response-message.js';
import { SelectActiveCardResponseMessage } from '../src/messages/response/select-active-card-response-message.js';
import { UseAbilityResponseMessage } from '../src/messages/response/use-ability-response-message.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { StateBuilder } from './helpers/state-builder.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';

/*
 * A Fossil is an Item that, when played, sits on the Bench as a 40 HP Colorless Basic creature with no attacks.
 * It can't retreat, may be discarded from play (not a Knock Out), and is the previous stage of its revived creature.
 */
describe('Fossils', () => {
    const fossil = { templateId: 'test-fossil', type: 'item' as const };
    const revived = { templateId: 'fossil-revived', type: 'creature' as const };

    const testRepository = new MockCardRepository({
        creatures: {
            'fossil-revived': {
                templateId: 'fossil-revived',
                name: 'Fossil Revived',
                maxHp: 90,
                type: 'water',
                weakness: 'grass',
                retreatCost: 1,
                previousStageName: 'Test Fossil',
                attacks: [{ name: 'Ancient Bite', damage: 40, energyRequirements: [{ type: 'water', amount: 1 }] }],
            },
        },
        supporters: {
            'item-search-supporter': {
                templateId: 'item-search-supporter',
                name: 'Item Search Supporter',
                effects: [{ type: 'move-cards', source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'item' }, count: 1 }, destination: { location: 'hand' }}],
            },
        },
        items: {
            'test-fossil': {
                templateId: 'test-fossil',
                name: 'Test Fossil',
                effects: [],
                fossil: { maxHp: 40 },
            },
        },
    });

    const run = (config: Parameters<typeof runTestGame>[0]) => runTestGame({ customRepository: testRepository, ...config });

    describe('playing', () => {
        it('puts the Fossil on the Bench as an undamaged creature, keeping it out of the discard pile', () => {
            const { state } = run({
                actions: [ new PlayCardResponseMessage('test-fossil', 'item') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [ fossil ]),
                ),
            });

            expect(state.field.creatures[0].map(getCurrentTemplateId)).to.deep.equal([ 'basic-creature', 'test-fossil' ]);
            expect(state.field.creatures[0][1].damageTaken).to.equal(0);
            expect(state.hand[0]).to.have.length(0);
            expect(state.discard[0]).to.have.length(0);
        });

        it('can\'t be played to a full Bench', () => {
            const { state } = run({
                actions: [ expectRejected(new PlayCardResponseMessage('test-fossil', 'item'), 'Bench is full') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withHand(0, [ fossil ]),
                ),
            });

            expect(state.field.creatures[0]).to.have.length(4);
            expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ 'test-fossil' ]);
        });
    });

    describe('as a creature', () => {
        it('is knocked out at 40 damage, giving the opponent a point and going to the discard pile as an item', () => {
            const { state } = run({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-hp-creature'),
                    StateBuilder.withCreatures(1, 'test-fossil', [ 'basic-creature' ]),
                    StateBuilder.withDamage('test-fossil-1', 20),
                    StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
                ),
            });

            expect(state.points[0]).to.equal(1, 'Knocking out a Fossil is worth a point');
            expect(state.field.creatures[1].map(getCurrentTemplateId)).to.deep.equal([ 'basic-creature' ]);
            expect(state.discard[1].map(card => [ card.templateId, card.type ])).to.deep.equal([[ 'test-fossil', 'item' ]]);
        });

        it('survives damage below its HP', () => {
            const { state } = run({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'test-fossil'),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
            expect(state.points[0]).to.equal(0);
        });

        it('can\'t attack', () => {
            const { state } = run({
                actions: [ expectRejected(new AttackResponseMessage(0), 'Invalid attack index') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'test-fossil', [ 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(0);
        });

        it('can\'t retreat', () => {
            const { state } = run({
                actions: [ expectRejected(new RetreatResponseMessage(0), 'Retreat is prevented') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'test-fossil', [ 'basic-creature' ]),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('test-fossil');
        });

        it('is promoted to Active when the Active is knocked out', () => {
            const { state } = run({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-hp-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'test-fossil' ]),
                    StateBuilder.withDamage('basic-creature-1', 40),
                    StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
                ),
            });

            expect(state.field.creatures[1].map(getCurrentTemplateId)).to.deep.equal([ 'test-fossil' ]);
        });
    });

    describe('evolving', () => {
        it('evolves into the creature that names it as its previous stage, keeping the Fossil beneath', () => {
            const { state } = run({
                actions: [ new EvolveResponseMessage('fossil-revived', 1) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'test-fossil' ]),
                    StateBuilder.withHand(0, [ revived ]),
                ),
            });

            const evolved = state.field.creatures[0][1];
            expect(evolved.evolutionStack.map(card => card.templateId)).to.deep.equal([ 'test-fossil', 'fossil-revived' ]);
            expect(state.hand[0]).to.have.length(0);
        });

        it('can\'t evolve the turn the Fossil was played', () => {
            const { state } = run({
                actions: [ expectRejected(new EvolveResponseMessage('fossil-revived', 1), 'Cannot evolve creature played this turn') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'test-fossil' ]),
                    StateBuilder.withHand(0, [ revived ]),
                    (s) => {
                        s.field.creatures[0][1].turnLastPlayed = s.turnCounter.turnNumber;
                    },
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][1])).to.equal('test-fossil');
        });

        it('can\'t evolve on the player\'s first turn', () => {
            const { state } = run({
                actions: [ expectRejected(new EvolveResponseMessage('fossil-revived', 1), 'Cannot evolve on first turn') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'test-fossil' ]),
                    StateBuilder.withHand(0, [ revived ]),
                    StateBuilder.withTurnNumber(0),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][1])).to.equal('test-fossil');
        });

        it('sends the whole evolved stack to the discard pile when knocked out, each card as what it is', () => {
            const { state } = run({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'high-hp-creature'),
                    StateBuilder.withCreatures(1, 'test-fossil', [ 'basic-creature' ]),
                    StateBuilder.withEvolution('test-fossil-1', 'fossil-revived'),
                    StateBuilder.withDamage('test-fossil-1', 40),
                    StateBuilder.withEnergy('high-hp-creature-0', { fighting: 2 }),
                ),
            });

            expect(state.discard[1].map(card => [ card.templateId, card.type ])).to.deep.equal([[ 'test-fossil', 'item' ], [ 'fossil-revived', 'creature' ]]);
            expect(state.points[0]).to.equal(1);
        });
    });

    describe('discarding from play', () => {
        it('moves a Benched Fossil to the discard pile without giving the opponent a point', () => {
            const { state } = run({
                actions: [ new UseAbilityResponseMessage(1) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'test-fossil' ]),
                    StateBuilder.withCreatures(1, 'basic-creature'),
                ),
            });

            expect(state.field.creatures[0].map(getCurrentTemplateId)).to.deep.equal([ 'basic-creature' ]);
            expect(state.discard[0].map(card => [ card.templateId, card.type ])).to.deep.equal([[ 'test-fossil', 'item' ]]);
            expect(state.points).to.deep.equal([ 0, 0 ]);
        });

        it('moves the damaged Fossil too, with the energy attached to it', () => {
            const { state } = run({
                actions: [ new UseAbilityResponseMessage(1) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'test-fossil' ]),
                    StateBuilder.withDamage('test-fossil-0-0', 30),
                    StateBuilder.withEnergy('test-fossil-0-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[0]).to.have.length(1);
            expect(state.energy.attachedEnergyByInstance['test-fossil-0-0']?.fire ?? 0).to.equal(0);
            expect(state.points).to.deep.equal([ 0, 0 ]);
        });

        it('lets a Fossil in the Active spot be discarded, then the player promotes a Benched card', () => {
            const { state } = run({
                actions: [ new UseAbilityResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'test-fossil', [ 'basic-creature' ]),
                ),
            });

            expect(state.field.creatures[0].map(getCurrentTemplateId)).to.deep.equal([ 'basic-creature' ]);
            expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ 'test-fossil' ]);
            expect(state.points).to.deep.equal([ 0, 0 ]);
        });

        it('can\'t be used by a creature without an ability', () => {
            run({
                actions: [ expectRejected(new UseAbilityResponseMessage(1), 'Cannot use ability - no ability') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'test-fossil', [ 'basic-creature' ]),
                ),
            });
        });
    });

    describe('as an item', () => {
        it('is found by a search for an item', () => {
            const { state } = run({
                actions: [ new PlayCardResponseMessage('item-search-supporter', 'supporter') ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'item-search-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [ revived, fossil ]),
                ),
            });

            expect(state.hand[0].map(card => [ card.templateId, card.type ])).to.deep.equal([[ 'test-fossil', 'item' ]]);
        });
    });
});
