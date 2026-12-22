import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { Controllers } from '../../src/controllers/controllers.js';
import { matchesTurnScope } from '../../src/effects/turn-scope.js';
import { CreatureAbility, CreatureData, Trigger, TurnScope } from '../../src/repository/card-types.js';
import { FieldPosition } from '../../src/repository/targets/field-target.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

describe('Phase trigger turn scope', () => {
    const scopes: TurnScope[] = [ 'own', 'opponent', 'each' ];
    const phases = [ 'end-of-turn', 'start-of-turn', 'on-checkup' ] as const;

    const healSelf = { type: 'hp', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'source' }, operation: 'heal' } as const;
    const creature = (templateId: string, trigger?: Trigger, requiredPosition?: FieldPosition): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 200,
        type: 'water',
        retreatCost: 1,
        attacks: [],
        ...(trigger && { ability: { name: 'Heal', trigger, effects: [ healSelf ], ...(requiredPosition && { requiredPosition }) } as CreatureAbility }),
    });

    const triggerOf = (phase: typeof phases[number], turn: TurnScope, firstTurnOnly = false): Trigger => phase === 'end-of-turn'
        ? { type: phase, turn, ...(firstTurnOnly && { firstTurnOnly }) }
        : { type: phase, turn };

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain'),
            ...Object.fromEntries(phases.flatMap(phase => scopes.map(scope => [ `${phase}-${scope}`, creature(`${phase}-${scope}`, triggerOf(phase, scope)) ]))),
            'end-of-turn-each-bench': creature('end-of-turn-each-bench', triggerOf('end-of-turn', 'each'), 'bench'),
            'end-of-turn-each-active': creature('end-of-turn-each-active', triggerOf('end-of-turn', 'each'), 'active'),
            'first-turn-each': creature('first-turn-each', triggerOf('end-of-turn', 'each', true)),
            'first-turn-opponent': creature('first-turn-opponent', triggerOf('end-of-turn', 'opponent', true)),
        },
    });

    const DAMAGE = 100;
    const HEALED = DAMAGE - 20;

    /*
     * Player 0 ends their turn: the end of turn and checkup of player 0's turn happen, then the start of player 1's turn.
     * Each player has a damaged creature with the ability; the damage tells whether it triggered.
     */
    const damaged = (player: number, active: string, bench: string[]) => [
        StateBuilder.withDamage(`${active}-${player}`, DAMAGE),
        ...bench.map((templateId, index) => StateBuilder.withDamage(`${templateId}-${player}-${index}`, DAMAGE)),
    ];
    const endTurnWith = (player0: string, player1: string, player0Bench: string[] = [], player1Bench: string[] = [], turnNumber = 2) => runTestGame({
        actions: [ new EndTurnResponseMessage() ],
        customRepository: repository,
        stateCustomizer: StateBuilder.combine(
            StateBuilder.withCreatures(0, player0, player0Bench),
            StateBuilder.withCreatures(1, player1, player1Bench),
            StateBuilder.withTurnNumber(turnNumber),
            ...damaged(0, player0, player0Bench),
            ...damaged(1, player1, player1Bench),
        ),
    }).state;

    const damageOf = (state: ControllerState<Controllers>, player: number, fieldIndex = 0) => state.field.creatures[player][fieldIndex].damageTaken;
    const triggered = (state: ControllerState<Controllers>, player: number, fieldIndex = 0) => damageOf(state, player, fieldIndex) === HEALED;

    describe('matchesTurnScope', () => {
        it('should match the owner\'s own turn for own and each, but not opponent', () => {
            expect(matchesTurnScope('own', 0, 0)).to.be.true;
            expect(matchesTurnScope('each', 0, 0)).to.be.true;
            expect(matchesTurnScope('opponent', 0, 0)).to.be.false;
        });

        it('should match the opponent\'s turn for opponent and each, but not own', () => {
            expect(matchesTurnScope('opponent', 0, 1)).to.be.true;
            expect(matchesTurnScope('each', 0, 1)).to.be.true;
            expect(matchesTurnScope('own', 0, 1)).to.be.false;
        });
    });

    describe('the turn it applies to', () => {
        // The turn player is player 0 at the end of turn and checkup, and player 1 at the start of turn
        const expectedFiring: Record<typeof phases[number], Record<TurnScope, { player0: boolean, player1: boolean }>> = {
            'end-of-turn': {
                own: { player0: true, player1: false },
                opponent: { player0: false, player1: true },
                each: { player0: true, player1: true },
            },
            'on-checkup': {
                own: { player0: true, player1: false },
                opponent: { player0: false, player1: true },
                each: { player0: true, player1: true },
            },
            'start-of-turn': {
                own: { player0: false, player1: true },
                opponent: { player0: true, player1: false },
                each: { player0: true, player1: true },
            },
        };

        for (const phase of phases) {
            for (const scope of scopes) {
                const { player0, player1 } = expectedFiring[phase][scope];
                it(`should ${player0 ? 'trigger' : 'skip'} the player who ended their turn and ${player1 ? 'trigger' : 'skip'} their opponent for ${phase} '${scope}'`, () => {
                    const state = endTurnWith(`${phase}-${scope}`, `${phase}-${scope}`);

                    expect(triggered(state, 0)).to.equal(player0, 'player 0 (ended the turn)');
                    expect(triggered(state, 1)).to.equal(player1, 'player 1 (the opponent)');
                });
            }
        }
    });

    describe('the whole field', () => {
        it('should trigger a bench-gated ability on the bench of either player', () => {
            const state = endTurnWith('plain', 'plain', [ 'end-of-turn-each-bench' ], [ 'end-of-turn-each-bench' ]);

            expect(triggered(state, 0, 1)).to.be.true;
            expect(triggered(state, 1, 1)).to.be.true;
        });

        it('should not trigger an active-gated ability on the bench', () => {
            const state = endTurnWith('plain', 'plain', [ 'end-of-turn-each-active' ], [ 'end-of-turn-each-active' ]);

            expect(triggered(state, 0, 1)).to.be.false;
            expect(triggered(state, 1, 1)).to.be.false;
        });

        it('should not trigger a bench-gated ability in the Active Spot', () => {
            const state = endTurnWith('end-of-turn-each-bench', 'end-of-turn-each-bench');

            expect(triggered(state, 0)).to.be.false;
            expect(triggered(state, 1)).to.be.false;
        });

        it('should trigger an ungated ability on the bench for the scoped turn only', () => {
            const state = endTurnWith('plain', 'plain', [ 'end-of-turn-own' ], [ 'end-of-turn-own' ]);

            expect(triggered(state, 0, 1)).to.be.true;
            expect(triggered(state, 1, 1)).to.be.false;
        });
    });

    describe('with first turn only', () => {
        it('should trigger at the end of the owner\'s first turn only, even for each', () => {
            const state = endTurnWith('first-turn-each', 'first-turn-each', [], [], 0);

            expect(triggered(state, 0)).to.be.true;
            expect(triggered(state, 1)).to.be.false;
        });

        it('should never trigger when scoped to the opponent\'s turn', () => {
            const state = endTurnWith('first-turn-opponent', 'first-turn-opponent', [], [], 0);

            expect(triggered(state, 0)).to.be.false;
            expect(triggered(state, 1)).to.be.false;
        });
    });

    describe('typing', () => {
        it('should require the turn scope on phase triggers', () => {
            // @ts-expect-error turn is required
            const endOfTurn: Trigger = { type: 'end-of-turn' };
            // @ts-expect-error turn is required
            const startOfTurn: Trigger = { type: 'start-of-turn' };
            // @ts-expect-error turn is required
            const onCheckup: Trigger = { type: 'on-checkup' };
            // @ts-expect-error ownTurnOnly was replaced by turn
            const legacy: Trigger = { type: 'end-of-turn', ownTurnOnly: true };

            expect([ endOfTurn, startOfTurn, onCheckup, legacy ]).to.have.length(4);
        });
    });
});
