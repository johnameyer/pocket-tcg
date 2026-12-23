import { expect } from 'chai';
import { CreatureData } from '../src/repository/card-types.js';
import { CreatureType } from '../src/repository/energy-types.js';
import { getCreatureTypes } from '../src/utils/creature-utils.js';
import { MockCardRepository } from './mock-repository.js';

const creatureOf = (type: CreatureData['type'], templateId = 'c'): CreatureData => ({
    templateId,
    name: templateId,
    maxHp: 100,
    type,
    retreatCost: 1,
    attacks: [{ name: 'Hit', damage: 10, energyRequirements: [{ type: 'colorless', amount: 1 }] }],
});

describe('Creature types', () => {
    it('reads a single type and a one-element list the same way', () => {
        expect(getCreatureTypes(creatureOf('fire'))).to.deep.equal([ 'fire' ]);
        expect(getCreatureTypes(creatureOf([ 'fire' ]))).to.deep.equal([ 'fire' ]);
    });

    it('reads every type of a multi-type creature, in order', () => {
        expect(getCreatureTypes(creatureOf([ 'fire', 'dragon' ]))).to.deep.equal([ 'fire', 'dragon' ]);
    });

    it('lists a repeated type once', () => {
        expect(getCreatureTypes(creatureOf([ 'fire', 'fire' ]))).to.deep.equal([ 'fire' ]);
    });

    it('accepts a list of types as creature data', () => {
        const types: CreatureType[] = [ 'fire', 'dragon' ];
        const data: CreatureData = creatureOf(types);
        expect(data.type).to.deep.equal([ 'fire', 'dragon' ]);
    });

    it('indexes a multi-type creature under each of its types, once', () => {
        const repository = new MockCardRepository({
            creatures: {
                'fire-dragon': creatureOf([ 'fire', 'dragon', 'fire' ], 'fire-dragon'),
                'lone-fire': creatureOf('fire', 'lone-fire'),
            },
        });
        expect(repository.getCreaturesOfType('dragon')).to.deep.equal([ 'fire-dragon' ]);
        expect(repository.getCreaturesOfType('fire').filter(id => id === 'fire-dragon')).to.have.length(1);
        expect(repository.getCreaturesOfType('fire')).to.include('lone-fire');
    });
});
