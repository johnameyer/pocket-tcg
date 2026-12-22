import { expect } from 'chai';
import { runTestGame } from '../helpers/test-helpers.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { PlayCardResponseMessage } from '../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { MockCardRepository } from '../mock-repository.js';

/**
 * Card-data shapes that rely on name filters: criteria spanning card types and partial names.
 */
describe('Name criteria in card data', () => {
    const creature = (templateId: string, name: string, extra: object = {}) => ({
        templateId, name, maxHp: 300, type: 'colorless' as const, weakness: 'fighting' as const, retreatCost: 1, attacks: [{ name: 'Tackle', damage: 10, energyRequirements: [] }], ...extra,
    });

    const testRepository = new MockCardRepository({
        creatures: {
            // "If your opponent's Active Pokemon has 'Team Rocket' in its name, this attack does 70 more damage."
            'conditional-name-attacker': creature('conditional-name-attacker', 'Conditional Name Attacker', {
                attacks: [{
                    name: 'Rocket Hunt',
                    damage: {
                        type: 'addition',
                        values: [
                            { type: 'constant', value: 30 },
                            {
                                type: 'comparison',
                                left: { type: 'count', countType: 'field', criteria: { player: 'opponent', position: 'active', fieldCriteria: { cardCriteria: { names: { contains: 'Team Rocket' }}}}},
                                operator: '>=',
                                right: { type: 'constant', value: 1 },
                                trueValue: { type: 'constant', value: 70 },
                                falseValue: { type: 'constant', value: 0 },
                            },
                        ],
                    },
                    energyRequirements: [],
                }],
            }),
            'rocket-defender': creature('rocket-defender', 'Team Rocket\'s Defender'),
            'plain-defender': creature('plain-defender', 'Plain Defender'),
            'rocket-creature-a': creature('rocket-creature-a', 'Team Rocket\'s Alpha'),
            'rocket-creature-b': creature('rocket-creature-b', 'Team Rocket\'s Beta'),
            'rocket-creature-c': creature('rocket-creature-c', 'Team Rocket\'s Gamma'),
            'other-creature': creature('other-creature', 'Other Creature'),
            magneton: creature('magneton', 'Magneton'),
            heliolisk: creature('heliolisk', 'Heliolisk'),
        },
        items: {
            'clemonts-backpack': { templateId: 'clemonts-backpack', name: 'Clemont\'s Backpack', effects: [] },
        },
        supporters: {
            // "Flip a coin until you get tails. For each heads, put a random Pokemon with 'Team Rocket' in its name from your deck into your hand."
            'rocket-researcher': {
                templateId: 'rocket-researcher',
                name: 'Rocket Researcher',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'self', location: 'deck', criteria: { cardType: 'creature', names: { contains: 'Team Rocket' }}, count: { type: 'flip-until-tails', headsValue: 1 }},
                    destination: { location: 'hand' },
                }],
            },
            // "Put 2 random cards from among Magneton, Heliolisk, and Clemont's Backpack from your deck into your hand."
            'name-pool-supporter': {
                templateId: 'name-pool-supporter',
                name: 'Name Pool Supporter',
                effects: [{
                    type: 'move-cards',
                    source: { type: 'random', player: 'self', location: 'deck', criteria: { names: [ 'Magneton', 'Heliolisk', 'Clemont\'s Backpack' ] }, count: 2 },
                    destination: { location: 'hand' },
                }],
            },
        },
    });

    const templates = (cards: Array<{ templateId: string }>) => cards.map(card => card.templateId).sort();

    describe('conditional damage on a partial name of the opponent\'s Active', () => {
        const attackInto = (defender: string) => runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'conditional-name-attacker'),
                StateBuilder.withCreatures(1, defender),
            ),
        }).state.field.creatures[1][0].damageTaken;

        it('deals bonus damage when the Active has the text in its name', () => {
            expect(attackInto('rocket-defender')).to.equal(100);
        });

        it('deals base damage when the Active does not have the text in its name', () => {
            expect(attackInto('plain-defender')).to.equal(30);
        });
    });

    describe('random search by partial name', () => {
        const run = (flips: boolean[]) => runTestGame({
            actions: [ new PlayCardResponseMessage('rocket-researcher', 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [{ templateId: 'rocket-researcher', type: 'supporter' }]),
                StateBuilder.withDeck(0, [{ templateId: 'rocket-creature-a' }, { templateId: 'other-creature' }, { templateId: 'rocket-creature-b' }, { templateId: 'rocket-creature-c' }]),
                StateBuilder.withMockedCoinFlips(flips),
            ),
        }).state;

        it('moves one matching creature per heads and never a non-matching one', () => {
            const state = run([ true, true, false ]);

            expect(state.hand[0]).to.have.length(2);
            expect(state.hand[0].every(card => card.templateId.startsWith('rocket-creature'))).to.equal(true, 'Only creatures with the text in their name should be moved');
            expect(state.deck[0]).to.have.length(2);
            expect(state.deck[0].map(card => card.templateId)).to.include('other-creature');
        });

        it('moves nothing when the first flip is tails', () => {
            const state = run([ false ]);

            expect(state.hand[0]).to.have.length(0);
            expect(state.deck[0]).to.have.length(4);
        });
    });

    describe('random search from a pool of names across card types', () => {
        it('moves cards from the named pool regardless of card type', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('name-pool-supporter', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'name-pool-supporter', type: 'supporter' }]),
                    StateBuilder.withDeck(0, [
                        { templateId: 'magneton' },
                        { templateId: 'other-creature' },
                        { templateId: 'clemonts-backpack', type: 'item' },
                        { templateId: 'heliolisk' },
                    ]),
                ),
            });

            expect(state.hand[0]).to.have.length(2);
            expect(templates(state.hand[0]).every(id => [ 'magneton', 'heliolisk', 'clemonts-backpack' ].includes(id))).to.equal(true, 'Only named cards should be moved');
            expect(state.deck[0]).to.have.length(2);
            expect(state.deck[0].map(card => card.templateId)).to.include('other-creature');
        });
    });
});
