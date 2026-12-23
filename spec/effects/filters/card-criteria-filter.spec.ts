import { expect } from 'chai';
import { CardCriteriaFilter } from '../../../src/effects/filters/card-criteria-filter.js';
import { GameCard } from '../../../src/controllers/card-types.js';
import { MockCardRepository } from '../../mock-repository.js';

describe('CardCriteriaFilter', () => {
    describe('filter', () => {
        it('should return all cards when criteria is undefined', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'item', templateId: 'item-1' },
                { instanceId: '2', type: 'supporter', templateId: 'supporter-1' },
                { instanceId: '3', type: 'creature', templateId: 'basic-creature' },
            ];

            const result = CardCriteriaFilter.filter(cards, undefined, cardRepository);

            expect(result.length).to.equal(3);
        });

        it('should return all cards when criteria is empty', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'item', templateId: 'item-1' },
                { instanceId: '2', type: 'supporter', templateId: 'supporter-1' },
            ];

            const result = CardCriteriaFilter.filter(cards, {}, cardRepository);

            expect(result.length).to.equal(2);
        });

        it('should filter by card type', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'item', templateId: 'item-1' },
                { instanceId: '2', type: 'supporter', templateId: 'supporter-1' },
                { instanceId: '3', type: 'item', templateId: 'item-2' },
            ];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'item' },
                cardRepository,
            );

            expect(result.length).to.equal(2);
            expect(result.every(c => c.type === 'item')).to.be.true;
        });

        it('should filter trainer cards (items, supporters, tools and stadiums, but not creatures)', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'item', templateId: 'item-1' },
                { instanceId: '2', type: 'supporter', templateId: 'supporter-1' },
                { instanceId: '3', type: 'creature', templateId: 'basic-creature' },
                { instanceId: '4', type: 'tool', templateId: 'tool-1' },
                { instanceId: '5', type: 'stadium', templateId: 'stadium-1' },
            ];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'trainer' },
                cardRepository,
            );

            expect(result.map(c => c.instanceId)).to.deep.equal([ '1', '2', '4', '5' ]);
        });

        it('should return empty array when no cards match criteria', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'creature', templateId: 'basic-creature' },
            ];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'item' },
                cardRepository,
            );

            expect(result.length).to.equal(0);
        });

        it('should return empty array when cards array is empty', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'item' },
                cardRepository,
            );

            expect(result.length).to.equal(0);
        });

        it('should match only colorless creatures by colorless type', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'creature', templateId: 'tank-creature' },
                { instanceId: '2', type: 'creature', templateId: 'basic-creature' },
                { instanceId: '3', type: 'creature', templateId: 'high-hp-creature' },
            ];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'creature', isType: 'colorless' },
                cardRepository,
            );

            expect(result.map(card => card.templateId)).to.deep.equal([ 'tank-creature' ]);
        });
    });

    describe('isType dragon', () => {
        it('should match only dragon creatures by dragon type', () => {
            const cardRepository = new MockCardRepository({
                creatures: {
                    'dragon-creature': {
                        templateId: 'dragon-creature',
                        name: 'Dragon Creature',
                        maxHp: 100,
                        type: 'dragon',
                        retreatCost: 2,
                        attacks: [{ name: 'Dragon Claw', damage: 60, energyRequirements: [{ type: 'colorless', amount: 2 }] }],
                    },
                },
            });
            const cards: GameCard[] = [
                { instanceId: '1', type: 'creature', templateId: 'dragon-creature' },
                { instanceId: '2', type: 'creature', templateId: 'basic-creature' },
                { instanceId: '3', type: 'creature', templateId: 'tank-creature' },
            ];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'creature', isType: 'dragon' },
                cardRepository,
            );

            expect(result.map(card => card.templateId)).to.deep.equal([ 'dragon-creature' ]);
        });
    });

    describe('isType on multi-type creatures', () => {
        const cardRepository = new MockCardRepository({
            creatures: {
                'fire-dragon-creature': {
                    templateId: 'fire-dragon-creature',
                    name: 'Fire Dragon Creature',
                    maxHp: 100,
                    type: [ 'fire', 'dragon' ],
                    retreatCost: 2,
                    attacks: [{ name: 'Dragon Claw', damage: 60, energyRequirements: [{ type: 'colorless', amount: 2 }] }],
                },
            },
        });
        const cards: GameCard[] = [
            { instanceId: '1', type: 'creature', templateId: 'fire-dragon-creature' },
            { instanceId: '2', type: 'creature', templateId: 'tank-creature' },
        ];

        it('should match by any of its types', () => {
            for (const isType of [ 'fire', 'dragon' ] as const) {
                const result = CardCriteriaFilter.filter(cards, { cardType: 'creature', isType }, cardRepository);
                expect(result.map(card => card.templateId)).to.include('fire-dragon-creature');
            }
        });

        it('should not match a type it does not have', () => {
            const result = CardCriteriaFilter.filter(cards, { cardType: 'creature', isType: 'water' }, cardRepository);
            expect(result.map(card => card.templateId)).to.not.include('fire-dragon-creature');
        });

        it('should combine with names', () => {
            const matching = CardCriteriaFilter.filter(cards, { cardType: 'creature', isType: 'dragon', names: [ 'Fire Dragon Creature' ] }, cardRepository);
            expect(matching.map(card => card.templateId)).to.deep.equal([ 'fire-dragon-creature' ]);
            const other = CardCriteriaFilter.filter(cards, { cardType: 'creature', isType: 'dragon', names: [ 'Tank Creature' ] }, cardRepository);
            expect(other).to.deep.equal([]);
        });
    });

    describe('names', () => {
        const cardRepository = new MockCardRepository();
        const cards: GameCard[] = [
            { instanceId: '1', type: 'item', templateId: 'basic-item' },
            { instanceId: '2', type: 'item', templateId: 'shuffle-item' },
            { instanceId: '3', type: 'supporter', templateId: 'basic-supporter' },
            { instanceId: '4', type: 'creature', templateId: 'basic-creature' },
            { instanceId: '5', type: 'creature', templateId: 'evolution-creature' },
            { instanceId: '6', type: 'stadium', templateId: 'basic-stadium' },
        ];
        const ids = (criteria: Parameters<typeof CardCriteriaFilter.filter>[1]) => CardCriteriaFilter.filter(cards, criteria, cardRepository).map(card => card.instanceId);

        it('keeps only cards with one of the given names', () => {
            expect(ids({ cardType: 'item', names: [ 'Shuffle Item' ] })).to.deep.equal([ '2' ]);
        });

        it('applies names to any card type', () => {
            expect(ids({ cardType: 'supporter', names: [ 'Basic Supporter' ] })).to.deep.equal([ '3' ]);
            expect(ids({ cardType: 'supporter', names: [ 'Basic Item' ] })).to.deep.equal([], 'A name of another card type should not match');
        });

        it('excludes cards with any of the excluded names', () => {
            expect(ids({ cardType: 'item', excludeNames: [ 'Basic Item' ] })).to.deep.equal([ '2' ]);
        });

        it('excludes names from creature criteria too', () => {
            expect(ids({ cardType: 'creature', excludeNames: [ 'Basic Creature' ] })).to.deep.equal([ '5' ]);
        });

        it('filters creatures by name without a card type', () => {
            expect(ids({ names: [ 'Evolution Creature' ] })).to.deep.equal([ '5' ]);
        });

        it('matches names across card types without a card type', () => {
            expect(ids({ names: [ 'Basic Item', 'Basic Supporter', 'Basic Creature' ] })).to.deep.equal([ '1', '3', '4' ]);
        });

        it('matches names case-sensitively', () => {
            expect(ids({ names: [ 'basic creature' ] })).to.deep.equal([]);
            expect(ids({ names: { contains: 'basic' }})).to.deep.equal([]);
        });

        it('matches names exactly rather than partially for lists', () => {
            expect(ids({ names: [ 'Basic' ] })).to.deep.equal([]);
        });

        it('matches names containing text across card types', () => {
            expect(ids({ names: { contains: 'Basic' }})).to.deep.equal([ '1', '3', '4', '6' ]);
            expect(ids({ names: { contains: 'Item' }})).to.deep.equal([ '1', '2' ]);
        });

        it('limits contains to the given card type', () => {
            expect(ids({ cardType: 'item', names: { contains: 'Basic' }})).to.deep.equal([ '1' ]);
        });

        it('excludes names containing text', () => {
            expect(ids({ excludeNames: { contains: 'Basic' }})).to.deep.equal([ '2', '5' ]);
            expect(ids({ cardType: 'creature', excludeNames: { contains: 'Evolution' }})).to.deep.equal([ '4' ]);
        });

        it('combines names with excludeNames', () => {
            expect(ids({ names: { contains: 'Item' }, excludeNames: [ 'Basic Item' ] })).to.deep.equal([ '2' ]);
        });

        it('combines names with creature criteria', () => {
            expect(ids({ cardType: 'creature', names: { contains: 'Creature' }, stage: 0 })).to.deep.equal([ '4' ]);
            expect(ids({ names: { contains: 'Basic' }, stage: 0 })).to.deep.equal([ '4' ], 'Creature criteria without a card type only match creatures');
            expect(ids({ names: { contains: 'Item' }, stage: 0 })).to.deep.equal([]);
        });

        it('matches creature names exactly via names without a card type', () => {
            expect(ids({ names: [ 'Basic Item' ], stage: 0 })).to.deep.equal([], 'A non-creature never satisfies creature criteria');
        });

        it('filters stadium cards by type', () => {
            expect(ids({ cardType: 'stadium' })).to.deep.equal([ '6' ]);
        });
    });
});
