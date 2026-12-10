import { expect } from 'chai';
import { mockRepository } from './mock-repository.js';

describe('CardRepository.getCard', () => {
    const cases = [
        { id: 'basic-creature', type: 'creature', getData: () => mockRepository.getCreature('basic-creature') },
        { id: 'basic-supporter', type: 'supporter', getData: () => mockRepository.getSupporter('basic-supporter') },
        { id: 'basic-item', type: 'item', getData: () => mockRepository.getItem('basic-item') },
        { id: 'basic-tool', type: 'tool', getData: () => mockRepository.getTool('basic-tool') },
        { id: 'basic-stadium', type: 'stadium', getData: () => mockRepository.getStadium('basic-stadium') },
    ];

    for (const { id, type, getData } of cases) {
        it(`returns the data and type of a ${type}`, () => {
            expect(mockRepository.getCard(id)).to.deep.equal({ data: getData(), type });
        });
    }

    it('throws for an unknown id', () => {
        expect(() => mockRepository.getCard('unknown-card')).to.throw('Card not found: unknown-card');
    });
});
