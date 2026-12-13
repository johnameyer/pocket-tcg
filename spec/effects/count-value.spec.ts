import { expect } from 'chai';
import { runTestGame } from '../helpers/test-helpers.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { PlayCardResponseMessage } from '../../src/messages/response/play-card-response-message.js';
import { MockCardRepository } from '../mock-repository.js';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { StadiumInPlayValue } from '../../src/repository/effect-value-types.js';
import { getEffectValueFromView, isResolvableFromView } from '../../src/effects/effect-utils.js';
import { HandlerDataBuilder } from '../helpers/handler-data-builder.js';

describe('Count Effect Value', () => {
    describe('Field Count', () => {
        it('should count all creatures on field', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'field-count-heal': {
                        templateId: 'field-count-heal',
                        name: 'Field Count Heal',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'field',
                                criteria: {}, // Count all creatures
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('field-count-heal', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'field-count-heal', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                ),
            });

            // Should heal by count of all field creatures (3 own + 2 opponent = 5)
            expect(state.field.creatures[0][0].damageTaken).to.equal(45, 'Should heal 5 HP (5 total creatures)');
        });

        it('should count own creatures only', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'own-field-count': {
                        templateId: 'own-field-count',
                        name: 'Own Field Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'field',
                                criteria: { player: 'self' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('own-field-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'own-field-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(27, 'Should heal 3 HP (3 own creatures)');
        });

        it('should count opponent creatures only', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'opp-field-count': {
                        templateId: 'opp-field-count',
                        name: 'Opponent Field Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'field',
                                criteria: { player: 'opponent' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('opp-field-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'opp-field-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(28, 'Should heal 2 HP (2 opponent creatures)');
        });

        it('should count only benched creatures', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'bench-count': {
                        templateId: 'bench-count',
                        name: 'Bench Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'field',
                                criteria: { position: 'bench' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'bench-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            // Should count benched creatures only (2 own + 1 opponent = 3)
            expect(state.field.creatures[0][0].damageTaken).to.equal(27, 'Should heal 3 HP (3 benched creatures)');
        });

        it('should count only own benched creatures', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'own-bench-count': {
                        templateId: 'own-bench-count',
                        name: 'Own Bench Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'field',
                                criteria: { player: 'self', position: 'bench' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('own-bench-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'own-bench-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(28, 'Should heal 2 HP (2 own benched)');
        });

        it('should count only active creatures', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'active-count': {
                        templateId: 'active-count',
                        name: 'Active Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'field',
                                criteria: { position: 'active' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('active-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'active-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            // Should count only active creatures (1 own + 1 opponent = 2)
            expect(state.field.creatures[0][0].damageTaken).to.equal(28, 'Should heal 2 HP (2 active creatures)');
        });
    });

    describe('Energy Count', () => {
        it('should count all energy on own creatures', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'energy-count-heal': {
                        templateId: 'energy-count-heal',
                        name: 'Energy Count Heal',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'energy',
                                fieldCriteria: { player: 'self' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('energy-count-heal', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'energy-count-heal', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 2, water: 1 }),
                    StateBuilder.withEnergy('basic-creature-0-0', { grass: 2 }),
                ),
            });

            // Should count all energy on own creatures (2 fire + 1 water + 2 grass = 5)
            expect(state.field.creatures[0][0].damageTaken).to.equal(45, 'Should heal 5 HP (5 total energy)');
        });

        it('should count energy on active creature only', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'active-energy-count': {
                        templateId: 'active-energy-count',
                        name: 'Active Energy Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'energy',
                                fieldCriteria: { player: 'self', position: 'active' },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('active-energy-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'active-energy-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 2, water: 1 }),
                    StateBuilder.withEnergy('basic-creature-0-0', { grass: 2 }),
                ),
            });

            // Should count only active creature energy (2 fire + 1 water = 3)
            expect(state.field.creatures[0][0].damageTaken).to.equal(47, 'Should heal 3 HP (3 energy on active)');
        });

        it('should count specific energy types only', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'fire-energy-count': {
                        templateId: 'fire-energy-count',
                        name: 'Fire Energy Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'energy',
                                fieldCriteria: { player: 'self' },
                                energyCriteria: { energyTypes: [ 'fire' ] },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('fire-energy-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'fire-energy-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 2, water: 1 }),
                    StateBuilder.withEnergy('basic-creature-0-0', { fire: 1, grass: 2 }),
                ),
            });

            // Should count only fire energy (2 + 1 = 3)
            expect(state.field.creatures[0][0].damageTaken).to.equal(47, 'Should heal 3 HP (3 fire energy)');
        });
    });

    describe('Card Count', () => {
        it('should count cards in opponent hand', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'opp-hand-count': {
                        templateId: 'opp-hand-count',
                        name: 'Opponent Hand Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'card',
                                player: 'opponent',
                                location: 'hand',
                            },
                            target: { type: 'fixed', player: 'opponent', position: 'active' },
                            operation: 'damage',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('opp-hand-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'opp-hand-count', type: 'supporter' }]),
                    StateBuilder.withHand(1, [
                        { templateId: 'basic-creature', type: 'creature' },
                        { templateId: 'basic-creature', type: 'creature' },
                        { templateId: 'basic-creature', type: 'creature' },
                        { templateId: 'basic-creature', type: 'creature' },
                    ]),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(4, 'Should deal damage equal to opponent hand (4)');
        });

        it('should count cards in own hand', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'own-hand-count': {
                        templateId: 'own-hand-count',
                        name: 'Own Hand Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'card',
                                player: 'self',
                                location: 'hand',
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('own-hand-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [
                        { templateId: 'own-hand-count', type: 'supporter' },
                        { templateId: 'basic-creature', type: 'creature' },
                        { templateId: 'basic-creature', type: 'creature' },
                    ]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            // After playing supporter, hand size is 2, so heal 2
            expect(state.field.creatures[0][0].damageTaken).to.equal(28, 'Should heal 2 HP (2 cards in hand after play)');
        });

        it('should count cards in discard pile', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'discard-count': {
                        templateId: 'discard-count',
                        name: 'Discard Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'card',
                                player: 'self',
                                location: 'discard',
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('discard-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'discard-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                    (state) => {
                        // Add some cards to discard pile
                        state.discard[0] = [
                            { templateId: 'basic-creature', type: 'creature', instanceId: 'discard-1' },
                            { templateId: 'basic-creature', type: 'creature', instanceId: 'discard-2' },
                            { templateId: 'basic-creature', type: 'creature', instanceId: 'discard-3' },
                        ];
                    },
                ),
            });

            // Should count discard pile (3 creatures + 1 supporter played = 4)
            expect(state.field.creatures[0][0].damageTaken).to.equal(26, 'Should heal 4 HP (4 cards in discard)');
        });
    });

    describe('Damage Count', () => {
        it('should count damage on own active creature', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'damage-count-heal': {
                        templateId: 'damage-count-heal',
                        name: 'Damage Count Heal',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'count',
                                countType: 'damage',
                                fieldCriteria: { player: 'self', position: 'active' },
                            },
                            target: { type: 'fixed', player: 'opponent', position: 'active' },
                            operation: 'damage',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('damage-count-heal', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withHand(0, [{ templateId: 'damage-count-heal', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 40),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(40, 'Should deal damage equal to own damage (40)');
        });
    });

    describe('Stadium In Play', () => {
        const stadiumCountDamage = (templateId: string, value: StadiumInPlayValue) => ({
            [templateId]: {
                templateId,
                name: templateId,
                effects: [{
                    type: 'hp' as const,
                    amount: value,
                    target: { type: 'fixed' as const, player: 'opponent' as const, position: 'active' as const },
                    operation: 'damage' as const,
                }],
            },
        });

        const testRepository = new MockCardRepository({
            supporters: {
                ...stadiumCountDamage('any-stadium-count', { type: 'stadium-in-play' }),
                ...stadiumCountDamage('own-stadium-count', { type: 'stadium-in-play', criteria: { player: 'self' }}),
                ...stadiumCountDamage('opponent-stadium-count', { type: 'stadium-in-play', criteria: { player: 'opponent' }}),
                ...stadiumCountDamage('contains-stadium-count', { type: 'stadium-in-play', criteria: { names: { contains: 'Basic' }}}),
                ...stadiumCountDamage('excluded-stadium-count', { type: 'stadium-in-play', criteria: { excludeNames: [ 'Basic Stadium' ] }}),
                ...stadiumCountDamage('named-stadium-count', { type: 'stadium-in-play', criteria: { names: [ 'Basic Stadium' ] }}),
            },
            creatures: {
                'stadium-attacker': {
                    templateId: 'stadium-attacker',
                    name: 'Stadium Attacker',
                    maxHp: 80,
                    type: 'colorless',
                    retreatCost: 1,
                    attacks: [{
                        name: 'Stadium Strike',
                        damage: {
                            type: 'addition',
                            values: [
                                { type: 'constant', value: 20 },
                                { type: 'multiplication', base: { type: 'stadium-in-play' }, multiplier: { type: 'constant', value: 40 }},
                            ],
                        },
                        energyRequirements: [{ type: 'colorless', amount: 1 }],
                    }],
                },
            },
        });

        const playSupporter = (templateId: string, ...customizers: Parameters<typeof StateBuilder.combine>) => runTestGame({
            actions: [ new PlayCardResponseMessage(templateId, 'supporter') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withHand(0, [{ templateId, type: 'supporter' }]),
                ...customizers,
            ),
        });

        it('should be 1 when a stadium is in play', () => {
            const { state } = playSupporter('any-stadium-count', StateBuilder.withStadium('basic-stadium', 1));

            expect(state.field.creatures[1][0].damageTaken).to.equal(1, 'Should deal 1 damage (a stadium is in play)');
        });

        it('should be 0 when no stadium is in play', () => {
            const { state, getExecutedCount } = playSupporter('any-stadium-count');

            expect(getExecutedCount()).to.equal(1, 'Should have played the supporter');
            expect(state.field.creatures[1][0].damageTaken).to.equal(0, 'Should deal no damage (no stadium in play)');
        });

        it('should match only a stadium played by the source player', () => {
            expect(playSupporter('own-stadium-count', StateBuilder.withStadium('basic-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(1, 'Should count own stadium');
            expect(playSupporter('own-stadium-count', StateBuilder.withStadium('basic-stadium', 1)).state.field.creatures[1][0].damageTaken)
                .to.equal(0, 'Should not count opponent stadium');
        });

        it('should match only a stadium played by the opponent', () => {
            expect(playSupporter('opponent-stadium-count', StateBuilder.withStadium('basic-stadium', 1)).state.field.creatures[1][0].damageTaken)
                .to.equal(1, 'Should count opponent stadium');
            expect(playSupporter('opponent-stadium-count', StateBuilder.withStadium('basic-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(0, 'Should not count own stadium');
        });

        it('should match only a stadium with the given names', () => {
            expect(playSupporter('named-stadium-count', StateBuilder.withStadium('basic-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(1, 'Should count the named stadium');
            expect(playSupporter('named-stadium-count', StateBuilder.withStadium('hp-boost-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(0, 'Should not count a differently named stadium');
        });

        it('should match a stadium whose name contains the given text', () => {
            expect(playSupporter('contains-stadium-count', StateBuilder.withStadium('basic-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(1, 'Should match a name containing the text');
            expect(playSupporter('contains-stadium-count', StateBuilder.withStadium('hp-boost-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(0, 'Should not match a name without the text');
        });

        it('should not match a stadium with an excluded name', () => {
            expect(playSupporter('excluded-stadium-count', StateBuilder.withStadium('basic-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(0, 'Should not match the excluded name');
            expect(playSupporter('excluded-stadium-count', StateBuilder.withStadium('hp-boost-stadium', 0)).state.field.creatures[1][0].damageTaken)
                .to.equal(1, 'Should match any other name');
        });

        it('should add attack damage when a stadium is in play', () => {
            const attack = (...customizers: Parameters<typeof StateBuilder.combine>) => runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'stadium-attacker'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withEnergy('stadium-attacker-0', { fire: 1 }),
                    ...customizers,
                ),
            }).state;

            expect(attack(StateBuilder.withStadium('basic-stadium', 1)).field.creatures[1][0].damageTaken)
                .to.equal(60, 'Should deal 20 + 40 damage with a stadium in play');
            expect(attack().field.creatures[1][0].damageTaken)
                .to.equal(20, 'Should deal only the base 20 damage without a stadium');
        });

        describe('from a handler view', () => {
            const anyStadium: StadiumInPlayValue = { type: 'stadium-in-play' };

            it('should be 1 for the stadium in play', () => {
                const handlerData = HandlerDataBuilder.default(HandlerDataBuilder.withStadium('basic-stadium', 1, 'Basic Stadium'));

                expect(getEffectValueFromView(anyStadium, handlerData, testRepository, { sourcePlayer: 0 })).to.equal(1);
            });

            it('should be 0 without a stadium', () => {
                expect(getEffectValueFromView(anyStadium, HandlerDataBuilder.default(), testRepository, { sourcePlayer: 0 })).to.equal(0);
            });

            it('should scale the presence with arithmetic', () => {
                const handlerData = HandlerDataBuilder.default(HandlerDataBuilder.withStadium('basic-stadium', 1, 'Basic Stadium'));
                const bonus = { type: 'addition' as const, values: [
                    { type: 'constant' as const, value: 20 },
                    { type: 'multiplication' as const, base: anyStadium, multiplier: { type: 'constant' as const, value: 40 }},
                ] };

                expect(getEffectValueFromView(bonus, handlerData, testRepository, { sourcePlayer: 0 })).to.equal(60);
                expect(getEffectValueFromView(bonus, HandlerDataBuilder.default(), testRepository, { sourcePlayer: 0 })).to.equal(20);
            });

            it('should match criteria relative to the source player', () => {
                const handlerData = HandlerDataBuilder.default(HandlerDataBuilder.withStadium('basic-stadium', 1, 'Basic Stadium'));
                const ownStadium: StadiumInPlayValue = { type: 'stadium-in-play', criteria: { player: 'self' }};
                const otherName: StadiumInPlayValue = { type: 'stadium-in-play', criteria: { names: [ 'Other Stadium' ] }};

                expect(getEffectValueFromView(ownStadium, handlerData, testRepository, { sourcePlayer: 1 })).to.equal(1, 'Should count the stadium for the player who played it');
                expect(getEffectValueFromView(ownStadium, handlerData, testRepository, { sourcePlayer: 0 })).to.equal(0, 'Should not count it for the other player');
                expect(getEffectValueFromView(otherName, handlerData, testRepository, { sourcePlayer: 1 })).to.equal(0, 'Should not count a differently named stadium');
            });

            it('should match names with contains and excludeNames', () => {
                const handlerData = HandlerDataBuilder.default(HandlerDataBuilder.withStadium('basic-stadium', 1, 'Basic Stadium'));
                const containing: StadiumInPlayValue = { type: 'stadium-in-play', criteria: { names: { contains: 'Basic' }}};
                const excluded: StadiumInPlayValue = { type: 'stadium-in-play', criteria: { excludeNames: { contains: 'Stadium' }}};

                expect(getEffectValueFromView(containing, handlerData, testRepository, { sourcePlayer: 0 })).to.equal(1);
                expect(getEffectValueFromView(excluded, handlerData, testRepository, { sourcePlayer: 0 })).to.equal(0);
            });

            it('should be resolvable from a view', () => {
                expect(isResolvableFromView(anyStadium)).to.equal(true);
            });
        });
    });

    describe('Combination with Multiplication', () => {
        it('should multiply count by constant', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'multiplied-bench-count': {
                        templateId: 'multiplied-bench-count',
                        name: 'Multiplied Bench Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'multiplication',
                                base: {
                                    type: 'count',
                                    countType: 'field',
                                    criteria: { player: 'self', position: 'bench' },
                                },
                                multiplier: { type: 'constant', value: 10 },
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('multiplied-bench-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'multiplied-bench-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 50),
                ),
            });

            // Should heal by (2 benched * 10 = 20)
            expect(state.field.creatures[0][0].damageTaken).to.equal(30, 'Should heal 20 HP (2 benched * 10)');
        });
    });

    describe('Combination with Addition', () => {
        it('should add multiple counts together', () => {
            const testRepository = new MockCardRepository({
                supporters: {
                    'combined-count': {
                        templateId: 'combined-count',
                        name: 'Combined Count',
                        effects: [{
                            type: 'hp',
                            amount: {
                                type: 'addition',
                                values: [
                                    {
                                        type: 'count',
                                        countType: 'field',
                                        criteria: { player: 'self', position: 'bench' },
                                    },
                                    {
                                        type: 'count',
                                        countType: 'field',
                                        criteria: { player: 'opponent', position: 'bench' },
                                    },
                                ],
                            },
                            target: { type: 'fixed', player: 'self', position: 'active' },
                            operation: 'heal',
                        }],
                    },
                },
            });

            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('combined-count', 'supporter') ],
                customRepository: testRepository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'combined-count', type: 'supporter' }]),
                    StateBuilder.withDamage('basic-creature-0', 30),
                ),
            });

            // Should heal by (2 own benched + 1 opponent benched = 3)
            expect(state.field.creatures[0][0].damageTaken).to.equal(27, 'Should heal 3 HP (2 own + 1 opp benched)');
        });
    });
});

describe('Counting creatures with a status condition', () => {
    const repository = new MockCardRepository({
        items: {
            'status-punisher': {
                templateId: 'status-punisher',
                name: 'Status Punisher',
                effects: [{
                    type: 'hp',
                    operation: 'damage',
                    amount: {
                        type: 'multiplication',
                        base: { type: 'constant', value: 30 },
                        multiplier: {
                            type: 'count',
                            countType: 'field',
                            criteria: { player: 'opponent', location: 'field', fieldCriteria: { hasStatusCondition: [ 'poison' ] }},
                        },
                    },
                    target: { type: 'fixed', player: 'opponent', position: 'active' },
                }],
            },
        },
    });

    const play = (...status: ReturnType<typeof StateBuilder.withStatusEffect>[]) => runTestGame({
        actions: [ new PlayCardResponseMessage('status-punisher', 'item') ],
        customRepository: repository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature'),
            StateBuilder.withCreatures(1, 'high-hp-creature', [ 'basic-creature' ]),
            StateBuilder.withHand(0, [{ templateId: 'status-punisher', type: 'item' }]),
            ...status,
        ),
    }).state.field.creatures[1][0].damageTaken;

    it('counts the creature that has it', () => {
        // Poison's own checkup damage doesn't apply until the turn ends
        expect(play(StateBuilder.withStatusEffect(1, 'poison'))).to.equal(30);
    });

    it('counts nothing when no creature has it', () => {
        expect(play()).to.equal(0);
    });
});
