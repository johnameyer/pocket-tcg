import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { Controllers } from '../../src/controllers/controllers.js';
import { resolveTurnPerspective } from '../../src/effects/turn-scope.js';
import { CreatureAbility, CreatureData, StadiumData, Trigger, TurnPerspective } from '../../src/repository/card-types.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

describe('Phase trigger perspective', () => {
    const phases = [ 'end-of-turn', 'start-of-turn', 'on-checkup' ] as const;
    const DAMAGE = 100;
    const HEAL = 20;

    // The effect of Soothing Shore: each of the acting player's Pokemon with Water Energy heals 20
    const healWatered = {
        type: 'hp',
        operation: 'heal',
        amount: { type: 'constant', value: 20 },
        target: { type: 'all-matching', criteria: { location: 'field', fieldCriteria: { hasEnergy: { water: 1 }}}},
    } as const;
    const healSource = { type: 'hp', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'source' }, operation: 'heal' } as const;

    const triggerOf = (phase: typeof phases[number], perspective?: TurnPerspective): Trigger => ({ type: phase, turn: 'each', ...(perspective && { perspective }) });
    const stadium = (templateId: string, trigger: Trigger): StadiumData => ({ templateId, name: templateId, effects: [ healWatered ], trigger });
    const creature = (templateId: string, ability?: Pick<CreatureAbility, 'trigger' | 'effects'>): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 200,
        type: 'water',
        retreatCost: 1,
        attacks: [],
        ...(ability && { ability: { name: 'Heal', ...ability } as CreatureAbility }),
    });

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain'),
            ...Object.fromEntries(phases.map(phase => [ `${phase}-turn-player`, creature(`${phase}-turn-player`, { trigger: triggerOf(phase, 'turn-player'), effects: [ healWatered ] }) ])),
            'bench-gated-turn-player': creature('bench-gated-turn-player', { trigger: triggerOf('end-of-turn', 'turn-player'), effects: [ healWatered ], requiredPosition: 'bench' } as CreatureAbility),
            'owner-each': creature('owner-each', { trigger: triggerOf('end-of-turn'), effects: [ healSource ] }),
        },
        stadiums: {
            ...Object.fromEntries(phases.flatMap(phase => [
                [ `${phase}-turn-player`, stadium(`${phase}-turn-player`, triggerOf(phase, 'turn-player')) ],
                [ `${phase}-owner`, stadium(`${phase}-owner`, triggerOf(phase, 'owner')) ],
                [ `${phase}-default`, stadium(`${phase}-default`, triggerOf(phase)) ],
            ])),
        },
    });

    // Both players have a damaged active creature with Water Energy and a damaged bench creature without
    const playGame = (turnPlayer: number, stadiumId: string | undefined, stadiumOwner: number, active = 'plain', bench = 'plain') => runTestGame({
        actions: [ new EndTurnResponseMessage() ],
        customRepository: repository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, active, [ bench ]),
            StateBuilder.withCreatures(1, active, [ bench ]),
            StateBuilder.withTurnNumber(2),
            StateBuilder.withTurn(turnPlayer),
            ...[ 0, 1 ].flatMap(player => [
                StateBuilder.withDamage(`${active}-${player}`, DAMAGE),
                StateBuilder.withDamage(`${bench}-${player}-0`, DAMAGE),
                StateBuilder.withEnergy(`${active}-${player}`, { water: 1 }),
            ]),
            ...(stadiumId ? [ StateBuilder.withStadium(stadiumId, stadiumOwner) ] : []),
        ),
    }).state;

    const healAmount = (state: ControllerState<Controllers>, player: number, fieldIndex = 0) => DAMAGE - state.field.creatures[player][fieldIndex].damageTaken;
    const healed = (state: ControllerState<Controllers>, player: number, fieldIndex = 0) => healAmount(state, player, fieldIndex) === HEAL;

    const turns = [
        { turnPlayer: 0, nextPlayer: 1 },
        { turnPlayer: 1, nextPlayer: 0 },
    ];
    // The player whose turn it is when the phase happens: the one ending their turn, or the one starting theirs
    const phasePlayer = (phase: typeof phases[number], turn: typeof turns[number]) => phase === 'start-of-turn' ? turn.nextPlayer : turn.turnPlayer;

    describe('resolveTurnPerspective', () => {
        it('should default to the owner', () => {
            expect(resolveTurnPerspective(undefined, 0, 1)).to.equal(0);
            expect(resolveTurnPerspective('owner', 0, 1)).to.equal(0);
        });

        it('should resolve to the turn player', () => {
            expect(resolveTurnPerspective('turn-player', 0, 1)).to.equal(1);
        });
    });

    for (const phase of phases) {
        describe(`${phase} of a stadium`, () => {
            for (const turn of turns) {
                for (const owner of [ 0, 1 ]) {
                    it(`should heal only the Water Energy Pokemon of the turn player on player ${turn.turnPlayer}'s turn with turn-player perspective, played by player ${owner}`, () => {
                        const state = playGame(turn.turnPlayer, `${phase}-turn-player`, owner);
                        const actor = phasePlayer(phase, turn);

                        expect(healed(state, actor)).to.be.true;
                        expect(healed(state, actor, 1), 'no Water Energy').to.be.false;
                        expect(healed(state, 1 - actor), 'other player').to.be.false;
                        expect(healed(state, 1 - actor, 1)).to.be.false;
                    });

                    for (const perspective of [ 'owner', 'default' ]) {
                        it(`should heal only the owner's Pokemon on player ${turn.turnPlayer}'s turn with ${perspective} perspective, played by player ${owner}`, () => {
                            const state = playGame(turn.turnPlayer, `${phase}-${perspective}`, owner);

                            expect(healed(state, owner)).to.be.true;
                            expect(healed(state, 1 - owner)).to.be.false;
                        });
                    }
                }
            }
        });
    }

    describe('of a creature', () => {
        for (const phase of phases) {
            it(`should resolve ${phase} for the turn player when asked to, healing only the turn player's Water Energy Pokemon`, () => {
                const turn = turns[0];
                const state = playGame(turn.turnPlayer, undefined, 0, `${phase}-turn-player`);
                const actor = phasePlayer(phase, turn);

                // Both players' abilities resolve for the turn player
                expect(healAmount(state, actor)).to.equal(2 * HEAL);
                expect(healAmount(state, 1 - actor)).to.equal(0);
            });
        }

        it('should leave a creature-owned trigger with the default perspective resolving for its owner', () => {
            const state = playGame(0, undefined, 0, 'owner-each');

            expect(healed(state, 0)).to.be.true;
            expect(healed(state, 1)).to.be.true;
        });

        it('should still gate a turn-player trigger on the position of the owner\'s creature', () => {
            const benched = playGame(0, undefined, 0, 'plain', 'bench-gated-turn-player');
            const active = playGame(0, undefined, 0, 'bench-gated-turn-player', 'plain');

            expect(healAmount(benched, 0), 'fires from the bench of both players').to.equal(2 * HEAL);
            expect(healAmount(benched, 1)).to.equal(0);
            expect(healAmount(active, 0), 'in the Active Spot').to.equal(0);
            expect(healAmount(active, 1)).to.equal(0);
        });
    });

    describe('typing', () => {
        it('should make the perspective optional and restricted to owner or turn-player', () => {
            const implicit: Trigger = { type: 'end-of-turn', turn: 'each' };
            const explicit: Trigger = { type: 'start-of-turn', turn: 'each', perspective: 'turn-player' };
            // @ts-expect-error only owner or turn-player
            const invalid: Trigger = { type: 'on-checkup', turn: 'each', perspective: 'opponent' };
            // @ts-expect-error only phase triggers have a perspective
            const unscoped: Trigger = { type: 'damaged', perspective: 'owner' };

            expect([ implicit, explicit, invalid, unscoped ]).to.have.length(4);
        });
    });
});
