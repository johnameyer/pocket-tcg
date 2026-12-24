import { expect } from 'chai';
import { EvolveResponseMessage } from '../../../../src/messages/response/evolve-response-message.js';
import { ActionValidator } from '../../../../src/effects/action-validator.js';
import { CreatureAbility } from '../../../../src/repository/card-types.js';
import { EvolutionTimingRule, ModifierEffect } from '../../../../src/repository/effect-types.js';
import { getCurrentTemplateId } from '../../../../src/utils/field-card-utils.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { HandlerDataBuilder } from '../../../helpers/handler-data-builder.js';
import { creatureCard, passiveAbility, testCreature, whileInPlay } from '../../../helpers/card-fixtures.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';

describe('Evolution Timing Effect', () => {
    // "While this Pokemon is in the Active Spot, it can evolve during your first turn or the turn you play it."
    const evolutionTiming = (allow: EvolutionTimingRule[]): ModifierEffect => ({ type: 'evolution-timing', allow, target: { isSource: true }, duration: whileInPlay });
    const flexibleEvolution = (allow: EvolutionTimingRule[] = [ 'first-turn', 'turn-played' ]): CreatureAbility => ({
        ...passiveAbility('Flexible Evolution', evolutionTiming(allow)),
        requiredPosition: 'active',
    });

    const repository = new MockCardRepository({
        creatures: {
            eevee: testCreature('eevee', { ability: flexibleEvolution() }),
            'turn-played-only': testCreature('turn-played-only', { ability: flexibleEvolution([ 'turn-played' ]) }),
            // Evolves from Eevee and keeps the ability, to be able to try evolving a second time
            vaporeon: testCreature('vaporeon', { previousStageName: 'Eevee', ability: flexibleEvolution() }),
            'vaporeon-ex': testCreature('vaporeon-ex', { previousStageName: 'Vaporeon' }),
            'turn-played-only-evolution': testCreature('turn-played-only-evolution', { previousStageName: 'Turn Played Only' }),
            plain: testCreature('plain'),
            'plain-evolution': testCreature('plain-evolution', { previousStageName: 'Plain' }),
            unrelated: testCreature('unrelated', { previousStageName: 'Something Else' }),
        },
    });

    // The default turn is player 0's second turn, so only creatures played on it are restricted
    const playedThisTurn = (position: number) => (state: Parameters<ReturnType<typeof StateBuilder.withTurnNumber>>[0]) => {
        state.field.creatures[0][position].turnLastPlayed = state.turnCounter.turnNumber;
    };
    const evolve = (evolution: string, setup: Array<ReturnType<typeof StateBuilder.withTurnNumber>>, ...actions: Parameters<typeof runTestGame>[0]['actions']) => runTestGame({
        actions: [ ...actions ],
        customRepository: repository,
        // A second card is there for the scripts that evolve twice
        stateCustomizer: StateBuilder.combine(StateBuilder.withHand(0, [ creatureCard(evolution), creatureCard('vaporeon-ex') ]), ...setup),
    });
    const formAt = (state: ReturnType<typeof evolve>['state'], position: number) => getCurrentTemplateId(state.field.creatures[0][position]);

    describe('the turn the creature was played', () => {
        it('lets the active creature evolve', () => {
            const { state } = evolve('vaporeon', [ StateBuilder.withCreatures(0, 'eevee'), playedThisTurn(0) ], new EvolveResponseMessage('vaporeon', 0));

            expect(formAt(state, 0)).to.equal('vaporeon');
        });

        it('does not let the same creature on the bench evolve', () => {
            const { state } = evolve('vaporeon', [ StateBuilder.withCreatures(0, 'plain', [ 'eevee' ]), playedThisTurn(1) ],
                expectRejected(new EvolveResponseMessage('vaporeon', 1), 'Cannot evolve creature played this turn'));

            expect(formAt(state, 1)).to.equal('eevee');
        });

        it('does not let a creature without it evolve', () => {
            const { state } = evolve('plain-evolution', [ StateBuilder.withCreatures(0, 'plain', [ 'eevee' ]), playedThisTurn(0) ],
                expectRejected(new EvolveResponseMessage('plain-evolution', 0), 'Cannot evolve creature played this turn'));

            expect(formAt(state, 0)).to.equal('plain');
        });

        it('does not let a creature of the other player evolve', () => {
            const { state } = evolve('plain-evolution', [ StateBuilder.withCreatures(0, 'plain'), StateBuilder.withCreatures(1, 'eevee'), playedThisTurn(0) ],
                expectRejected(new EvolveResponseMessage('plain-evolution', 0), 'Cannot evolve creature played this turn'));

            expect(formAt(state, 0)).to.equal('plain');
        });

        it('only allows evolving into an evolution of the creature', () => {
            const { state } = evolve('unrelated', [ StateBuilder.withCreatures(0, 'eevee'), playedThisTurn(0) ],
                expectRejected(new EvolveResponseMessage('unrelated', 0), 'Invalid evolution chain'));

            expect(formAt(state, 0)).to.equal('eevee');
        });

        it('still cannot evolve twice in a turn', () => {
            const { state } = evolve('vaporeon', [ StateBuilder.withCreatures(0, 'eevee'), playedThisTurn(0) ],
                new EvolveResponseMessage('vaporeon', 0),
                expectRejected(new EvolveResponseMessage('vaporeon-ex', 0), 'Creature already evolved this turn'));

            expect(formAt(state, 0)).to.equal('vaporeon');
        });

        it('is the only timing a creature allowing just that can bypass', () => {
            const { state } = evolve('turn-played-only-evolution', [ StateBuilder.withCreatures(0, 'turn-played-only'), StateBuilder.withTurnNumber(1) ],
                expectRejected(new EvolveResponseMessage('turn-played-only-evolution', 0), 'Cannot evolve on first turn'));

            expect(formAt(state, 0)).to.equal('turn-played-only');
        });
    });

    describe('the first turn', () => {
        it('lets the active creature evolve', () => {
            const { state } = evolve('vaporeon', [ StateBuilder.withCreatures(0, 'eevee'), StateBuilder.withTurnNumber(1) ], new EvolveResponseMessage('vaporeon', 0));

            expect(formAt(state, 0)).to.equal('vaporeon');
        });

        it('does not let the same creature on the bench evolve', () => {
            const { state } = evolve('vaporeon', [ StateBuilder.withCreatures(0, 'plain', [ 'eevee' ]), StateBuilder.withTurnNumber(1) ],
                expectRejected(new EvolveResponseMessage('vaporeon', 1), 'Cannot evolve on first turn'));

            expect(formAt(state, 1)).to.equal('eevee');
        });

        it('does not let a creature without it evolve', () => {
            const { state } = evolve('plain-evolution', [ StateBuilder.withCreatures(0, 'plain', [ 'eevee' ]), StateBuilder.withTurnNumber(1) ],
                expectRejected(new EvolveResponseMessage('plain-evolution', 0), 'Cannot evolve on first turn'));

            expect(formAt(state, 0)).to.equal('plain');
        });
    });

    describe('as seen by the validation of evolving', () => {
        type Customizer = ReturnType<typeof HandlerDataBuilder.withTurnNumber>;
        // Registers the ability of the creature at a position, as it is when the creature is played
        const withAbilityOf = (position: number): Customizer => handlerData => {
            const creature = handlerData.field.creatures[0][position];
            handlerData.effects.activePassiveEffects.push({
                id: `evolution-timing-${position}`,
                sourcePlayer: 0,
                effectName: 'Flexible Evolution',
                effect: evolutionTiming([ 'first-turn', 'turn-played' ]),
                duration: whileInPlay,
                createdTurn: 0,
                cardInstanceId: creature.fieldInstanceId,
            });
            creature.turnLastPlayed = handlerData.turnCounter.turnNumber;
        };
        const canEvolve = (active: string, bench: string[], position: number, ...customizers: Customizer[]) => ActionValidator.canEvolveCreature(
            HandlerDataBuilder.default(HandlerDataBuilder.withCreatures(0, active, bench), ...customizers), repository, 0, position,
        );

        it('allows the creature to evolve on the turn it was played only while it is active', () => {
            expect(canEvolve('eevee', [ 'plain' ], 0, withAbilityOf(0))).to.equal(true, 'Active');
            expect(canEvolve('plain', [ 'eevee' ], 1, withAbilityOf(1))).to.equal(false, 'Bench');
        });

        it('does not allow a creature without the ability to evolve on the turn it was played', () => {
            const playedNow: Customizer = handlerData => {
                handlerData.field.creatures[0][0].turnLastPlayed = handlerData.turnCounter.turnNumber;
            };

            expect(canEvolve('plain', [ 'eevee' ], 0, playedNow)).to.equal(false);
        });

        it('treats a creature that cannot evolve into anything as unable to evolve', () => {
            expect(canEvolve('vaporeon-ex', [], 0)).to.equal(false);
        });
    });
});
