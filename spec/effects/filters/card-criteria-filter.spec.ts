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

        it('should filter trainer cards (item or supporter)', () => {
            const cardRepository = new MockCardRepository();
            const cards: GameCard[] = [
                { instanceId: '1', type: 'item', templateId: 'item-1' },
                { instanceId: '2', type: 'supporter', templateId: 'supporter-1' },
                { instanceId: '3', type: 'creature', templateId: 'basic-creature' },
            ];

            const result = CardCriteriaFilter.filter(
                cards,
                { cardType: 'trainer' },
                cardRepository,
            );

            expect(result.length).to.equal(2);
            expect(result.every(c => c.type === 'item' || c.type === 'supporter')).to.be.true;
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
            expect(ids({ name: [ 'Evolution Creature' ] })).to.deep.equal([ '5' ]);
        });

        it('matches creature names regardless of case', () => {
            expect(ids({ name: [ 'basic creature' ] })).to.deep.equal([ '4' ]);
        });

        it('does not match non-creature cards by creature name', () => {
            expect(ids({ name: [ 'Basic Item' ] })).to.deep.equal([]);
        });

        it('filters stadium cards by type', () => {
            expect(ids({ cardType: 'stadium' })).to.deep.equal([ '6' ]);
        });
    });
});
