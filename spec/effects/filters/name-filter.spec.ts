import { expect } from 'chai';
import { NameFilter } from '../../../src/effects/filters/name-filter.js';

describe('NameFilter', () => {
    it('matches a name in an exact list', () => {
        expect(NameFilter.matches('Magneton', [ 'Magneton', 'Heliolisk' ])).to.equal(true);
    });

    it('does not match a name absent from an exact list, even as a substring', () => {
        expect(NameFilter.matches('Magneton', [ 'Magnet' ])).to.equal(false);
    });

    it('matches a name containing the text anywhere', () => {
        expect(NameFilter.matches('Team Rocket\'s Mewtwo', { contains: 'Team Rocket' })).to.equal(true);
        expect(NameFilter.matches('Giovanni\'s Team Rocket', { contains: 'Team Rocket' })).to.equal(true);
    });

    it('does not match a name without the text', () => {
        expect(NameFilter.matches('Mewtwo', { contains: 'Team Rocket' })).to.equal(false);
    });

    it('is case-sensitive', () => {
        expect(NameFilter.matches('Magneton', [ 'magneton' ])).to.equal(false);
        expect(NameFilter.matches('Team Rocket\'s Mewtwo', { contains: 'team rocket' })).to.equal(false);
    });
});
