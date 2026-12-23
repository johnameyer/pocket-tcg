import { expect } from 'chai';
import { UseAbilityResponseMessage } from '../../../src/messages/response/use-ability-response-message.js';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { CardInstanceControllerProvider, CardInstanceState } from '../../../src/controllers/card-instance-controller.js';
import { CardRepositoryControllerProvider } from '../../../src/controllers/card-repository-controller.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';

describe('Create Cards Effect', () => {
    const SWEET_HONEY = 'sweet-honey';
    const item = { templateId: 'basic-item', type: 'item' as const };

    const putInHand = (templateId: string, player?: 'opponent') => ({
        type: 'move-cards' as const,
        source: { type: 'create' as const, templateIds: [ templateId ] },
        destination: player ? { location: 'hand' as const, player } : { location: 'hand' as const },
    });

    const abilityCreature = (templateId: string, unlimited: boolean, effects: ReturnType<typeof putInHand>[]) => ({
        templateId,
        name: templateId,
        maxHp: 70,
        type: 'grass' as const,
        weakness: 'fire' as const,
        retreatCost: 1,
        attacks: [{ name: 'Bug Buzz', damage: 40, energyRequirements: [] }],
        ability: {
            name: 'Honey Gather',
            description: 'Put a Sweet Honey rental card into your hand.',
            trigger: { type: 'manual' as const, unlimited },
            effects,
        },
    });

    const testRepository = new MockCardRepository({
        creatures: {
            // Ribombee C1-015 as the game data is expected to write it
            'honey-gatherer': abilityCreature('honey-gatherer', false, [ putInHand(SWEET_HONEY) ]),
            'unlimited-honey-gatherer': abilityCreature('unlimited-honey-gatherer', true, [ putInHand(SWEET_HONEY) ]),
            'honey-giver': abilityCreature('honey-giver', false, [ putInHand(SWEET_HONEY, 'opponent') ]),
        },
        items: {
            [SWEET_HONEY]: {
                templateId: SWEET_HONEY,
                name: 'Sweet Honey',
                effects: [{ type: 'hp', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'active' }, operation: 'heal' }],
            },
        },
    });

    const withGatherer = (templateId: string) => StateBuilder.combine(
        StateBuilder.withCreatures(0, templateId),
        StateBuilder.withCreatures(1, 'basic-creature'),
    );

    it('puts a created card into the hand and records it in the ledger', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(withGatherer('honey-gatherer'), StateBuilder.withDeck(0, [ item ])),
        });

        expect(getExecutedCount()).to.equal(1);
        expect(state.hand[0].map(card => card.templateId)).to.deep.equal([ SWEET_HONEY ]);
        expect(state.hand[0][0].type).to.equal('item');
        expect(state.deck[0].length).to.equal(1, 'The deck is untouched');
        expect(state.cardInstances.created).to.deep.equal([{ instanceId: state.hand[0][0].instanceId, templateId: SWEET_HONEY, playerId: 0 }]);
    });

    it('creates the card for the other player when the destination says so', () => {
        const { state } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: withGatherer('honey-giver'),
        });

        expect(state.hand[0]).to.have.length(0);
        expect(state.hand[1].map(card => card.templateId)).to.deep.equal([ SWEET_HONEY ]);
        expect(state.cardInstances.created.map(record => record.playerId)).to.deep.equal([ 1 ]);
    });

    it('cannot be used when the hand is full', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(withGatherer('honey-gatherer'), StateBuilder.withHand(0, Array(10).fill(item))),
        });

        expect(getExecutedCount()).to.equal(0, 'The ability is not used');
        expect(state.hand[0]).to.have.length(10);
        expect(state.cardInstances.created).to.deep.equal([], 'Nothing was made');
        expect(state.cardInstances.nextInstanceId).to.equal(1, 'No instance was minted');
    });

    it('can be used again once the hand has room', () => {
        const { state } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(withGatherer('honey-gatherer'), StateBuilder.withHand(0, Array(9).fill(item))),
        });

        expect(state.hand[0]).to.have.length(10);
        expect(state.hand[0].filter(card => card.templateId === SWEET_HONEY)).to.have.length(1);
    });

    it('cannot be used when the other player\'s hand is full and the card is made for them', () => {
        runTestGame({
            actions: [ expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(withGatherer('honey-giver'), StateBuilder.withHand(1, Array(10).fill(item))),
        });
    });

    it('gives every created card its own instance id', () => {
        const { state } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0), new UseAbilityResponseMessage(0), new UseAbilityResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: withGatherer('unlimited-honey-gatherer'),
        });

        const ids = state.hand[0].map(card => card.instanceId);
        expect(ids).to.have.length(3);
        expect(new Set(ids).size).to.equal(3, 'Instance ids must be unique');
        expect(state.cardInstances.created.map(record => record.instanceId)).to.deep.equal(ids);
        expect(state.cardInstances.nextInstanceId).to.equal(4);
    });

    it('can only be used once when the ability is once per turn', () => {
        runTestGame({
            actions: [ new UseAbilityResponseMessage(0), expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
            customRepository: testRepository,
            stateCustomizer: withGatherer('honey-gatherer'),
        });
    });

    it('is played like any other card, and then is in the discard pile', () => {
        const { state } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0), new PlayCardResponseMessage(SWEET_HONEY, 'item') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(withGatherer('honey-gatherer'), StateBuilder.withDamage('honey-gatherer-0', 30)),
        });

        expect(state.field.creatures[0][0].damageTaken).to.equal(10, 'Healed by the card that was created');
        expect(state.hand[0]).to.have.length(0);
        expect(state.discard[0].map(card => card.templateId)).to.deep.equal([ SWEET_HONEY ]);
        expect(state.cardInstances.created).to.have.length(1, 'The ledger keeps a card that has left the hand');
    });

    describe('the instance counter', () => {
        const cardRepository = new CardRepositoryControllerProvider(testRepository).controller({}, {});
        const cardInstances = (state: CardInstanceState) => new CardInstanceControllerProvider().controller(state, { cardRepository });

        it('carries on from the state it was rebuilt from', () => {
            const state = new CardInstanceControllerProvider().initialState();
            const first = cardInstances(state).mintCard('basic-creature');
            const created = cardInstances(JSON.parse(JSON.stringify(state))).createCard(1, SWEET_HONEY);

            expect(first.instanceId).to.equal('card-1');
            expect(created).to.deep.equal({ instanceId: 'card-2', type: 'item', templateId: SWEET_HONEY });
        });

        it('shows handlers nothing of what has been created', () => {
            const controller = cardInstances({ nextInstanceId: 2, created: [{ instanceId: 'card-1', templateId: SWEET_HONEY, playerId: 1 }] });

            expect(controller.getFor(0)).to.deep.equal({});
            expect(controller.getFor(1)).to.deep.equal({});
        });
    });
});
