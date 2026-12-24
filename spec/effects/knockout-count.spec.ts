import { expect } from 'chai';
import { AttackResponseMessage, EndTurnResponseMessage, PlayCardResponseMessage, SelectActiveCardResponseMessage } from '../../src/messages/response/index.js';
import { EffectValue, TurnWindow } from '../../src/repository/effect-value-types.js';
import { KnockoutRecord } from '../../src/controllers/knockout-controller.js';
import { getEffectValueFromView, isResolvableFromView } from '../../src/effects/effect-utils.js';
import { StatusEffectType } from '../../src/controllers/status-effect-controller.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { HandlerDataBuilder } from '../helpers/handler-data-builder.js';
import { runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository, mockRepository } from '../mock-repository.js';

/** The number of knockouts of the source player's creatures matching the window, optionally from attacks only */
const ownKnockouts = (window: TurnWindow, damageSource: 'attack' | 'any' = 'attack'): EffectValue => ({ type: 'count', countType: 'knockout', player: 'self', window, damageSource });
const opponentLastTurn: TurnWindow = { type: 'last-turn', of: 'opponent' };

/** A bonus of `bonus` when the count is above 0, as "if any of your Pokemon were Knocked Out ..., this attack does N more damage" */
const bonusIfAny = (count: EffectValue, base: number, bonus: number): EffectValue => ({
    type: 'addition',
    values: [
        { type: 'constant', value: base },
        { type: 'comparison', left: count, operator: '>', right: { type: 'constant', value: 0 }, trueValue: { type: 'constant', value: bonus }, falseValue: { type: 'constant', value: 0 }},
    ],
});

const attacker = (templateId: string, damage: EffectValue, type: 'fire' | 'darkness' = 'fire') => ({
    templateId,
    name: templateId,
    maxHp: 100,
    type,
    retreatCost: 1,
    attacks: [{ name: 'Revenge', damage, energyRequirements: [{ type: 'colorless' as const, amount: 1 }] }],
});

const repository = new MockCardRepository({
    creatures: {
        // 20 damage, +60 if any of the owner's creatures were knocked out by an attack during the opponent's last turn
        'revenge-attacker': attacker('revenge-attacker', bonusIfAny(ownKnockouts(opponentLastTurn), 20, 60)),
        // 20 damage, +60 if any of the owner's creatures were knocked out by an attack during their own last turn
        'own-turn-attacker': attacker('own-turn-attacker', bonusIfAny(ownKnockouts({ type: 'last-turn', of: 'self' }), 20, 60)),
        // 20 damage, +60 if any of the owner's creatures were knocked out by an attack this turn
        'this-turn-attacker': attacker('this-turn-attacker', bonusIfAny(ownKnockouts({ type: 'this-turn' }), 20, 60)),
        // 20 damage, +40 for each time the owner's creatures were knocked out in any way during the game
        'scaling-attacker': attacker('scaling-attacker', {
            type: 'addition',
            values: [{ type: 'constant', value: 20 }, { type: 'multiplication', base: ownKnockouts({ type: 'game' }, 'any'), multiplier: { type: 'constant', value: 40 }}],
        }),
        // 20 damage, +60 if any of the owner's Darkness creatures were knocked out by an attack during the opponent's last turn
        'dark-revenge-attacker': attacker('dark-revenge-attacker', bonusIfAny({ ...ownKnockouts(opponentLastTurn), criteria: { cardType: 'creature', isType: 'darkness' }} as EffectValue, 20, 60)),
        // 20 damage, +60 if any of the opponent's creatures were knocked out by an attack during the owner's last turn
        'opponent-ko-attacker': attacker('opponent-ko-attacker', bonusIfAny({ type: 'count', countType: 'knockout', player: 'opponent', window: { type: 'last-turn', of: 'self' }, damageSource: 'attack' }, 20, 60)),
        // Hurts itself with its own attack
        'recoil-creature': {
            ...attacker('recoil-creature', { type: 'constant', value: 10 }),
            maxHp: 20,
            attacks: [{
                name: 'Recoil',
                damage: 10,
                energyRequirements: [{ type: 'colorless' as const, amount: 1 }],
                effects: [{ type: 'hp', operation: 'damage', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'active' }}],
            }],
        },
        'dark-creature': { ...attacker('dark-creature', { type: 'constant', value: 20 }, 'darkness'), maxHp: 60 },
        'sturdy-creature': { ...attacker('sturdy-creature', { type: 'constant', value: 20 }), maxHp: 200 },
        'fragile-creature': { ...attacker('fragile-creature', { type: 'constant', value: 20 }), maxHp: 20 },
    },
    supporters: {
        finisher: {
            templateId: 'finisher',
            name: 'Finisher',
            effects: [{ type: 'hp', operation: 'damage', amount: { type: 'constant', value: 500 }, target: { type: 'fixed', player: 'opponent', position: 'active' }}],
        },
    },
});

const records = (state: { knockouts: KnockoutRecord[][] }, player: number) => state.knockouts[player].map(({ templateId, turnNumber, damageSource }) => ({ templateId, turnNumber, damageSource }));

describe('Knockout count', () => {
    describe('recording knockouts', () => {
        it('records a knockout by an attack with the turn it happened on', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sturdy-creature'),
                    StateBuilder.withCreatures(1, 'fragile-creature', [ 'sturdy-creature' ]),
                    StateBuilder.withEnergy('sturdy-creature-0', { fire: 1 }),
                ),
            });

            expect(records(state, 1)).to.deep.equal([{ templateId: 'fragile-creature', turnNumber: 2, damageSource: 'attack' }]);
            expect(records(state, 0)).to.deep.equal([], 'The attacker lost nothing');
        });

        it('records a knockout by status damage as not from an attack', () => {
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage(), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sturdy-creature'),
                    StateBuilder.withCreatures(1, 'sturdy-creature', [ 'sturdy-creature' ]),
                    StateBuilder.withDamage('sturdy-creature-1', 195),
                    StateBuilder.withStatusEffect(1, 'poison'),
                ),
            });

            expect(state.statusEffects.activeStatusEffects[1].every(effect => effect.type !== StatusEffectType.POISONED)).to.be.true;
            expect(records(state, 1)).to.deep.equal([{ templateId: 'sturdy-creature', turnNumber: 2, damageSource: 'status' }]);
        });

        it('records a knockout by the creature\'s own attack as self-inflicted rather than from an attack', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'recoil-creature', [ 'sturdy-creature' ]),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('recoil-creature-0', { fire: 1 }),
                ),
            });

            expect(records(state, 0)).to.deep.equal([{ templateId: 'recoil-creature', turnNumber: 2, damageSource: 'self' }]);
        });

        it('records a knockout by an effect as not from an attack', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('finisher', 'supporter'), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sturdy-creature'),
                    StateBuilder.withCreatures(1, 'fragile-creature', [ 'sturdy-creature' ]),
                    StateBuilder.withHand(0, [{ templateId: 'finisher', type: 'supporter' }]),
                ),
            });

            expect(records(state, 1)).to.deep.equal([{ templateId: 'fragile-creature', turnNumber: 2, damageSource: 'effect' }]);
        });

        it('keeps the attack as the source when damage from an attack follows damage from elsewhere', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sturdy-creature'),
                    StateBuilder.withCreatures(1, 'sturdy-creature', [ 'sturdy-creature' ]),
                    StateBuilder.withDamage('sturdy-creature-1', 180),
                    StateBuilder.withEnergy('sturdy-creature-0', { fire: 1 }),
                    // The creature was last damaged by something other than an attack before the attack finishes it
                    state => {
                        state.field.lastDamageSources['sturdy-creature-1'] = 'effect';
                    },
                ),
            });

            expect(records(state, 1)).to.deep.equal([{ templateId: 'sturdy-creature', turnNumber: 2, damageSource: 'attack' }]);
        });

        it('records every creature knocked out together, benched ones included', () => {
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage(), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sturdy-creature'),
                    StateBuilder.withCreatures(1, 'sturdy-creature', [ 'fragile-creature', 'sturdy-creature' ]),
                    StateBuilder.withDamage('sturdy-creature-1', 195),
                    StateBuilder.withDamage('fragile-creature-1-0', 20),
                    StateBuilder.withStatusEffect(1, 'poison'),
                ),
            });

            expect(state.knockouts[1].map(record => record.templateId)).to.have.members([ 'sturdy-creature', 'fragile-creature' ]);
            expect(state.knockouts[1]).to.have.length(2);
        });
    });

    describe('in a damage boost', () => {
        it('boosts the attack the turn after the opponent knocked out one of the creatures by an attack', () => {
            const { state } = runTestGame({
                actions: [
                    new EndTurnResponseMessage(),
                    new AttackResponseMessage(0),
                    new SelectActiveCardResponseMessage(0),
                    new AttackResponseMessage(0),
                ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'fragile-creature', [ 'revenge-attacker' ]),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('sturdy-creature-1', { fire: 1 }),
                    StateBuilder.withEnergy('revenge-attacker-0-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(80, '20 base damage and 60 more');
        });

        it('does not boost when no creature was knocked out', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'revenge-attacker'),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('revenge-attacker-0', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
        });

        it('does not boost for a knockout that was not by damage from an attack', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'revenge-attacker'),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('revenge-attacker-0', { fire: 1 }),
                    state => {
                        state.knockouts[0] = [{ instanceId: 'x', templateId: 'basic-creature', turnNumber: 1, damageSource: 'effect' }];
                    },
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
        });

        it('scales with every knockout of the whole game, whatever the cause', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'scaling-attacker'),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('scaling-attacker-0', { fire: 1 }),
                    state => {
                        state.knockouts[0] = [
                            { instanceId: 'a', templateId: 'basic-creature', turnNumber: 0, damageSource: 'attack' },
                            { instanceId: 'b', templateId: 'basic-creature', turnNumber: 1, damageSource: 'effect' },
                        ];
                        // The opponent's losses are not the attacker's
                        state.knockouts[1] = [{ instanceId: 'c', templateId: 'basic-creature', turnNumber: 1, damageSource: 'attack' }];
                    },
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(100, '20 base damage and 40 for each of the 2 knockouts');
        });

        it('only counts creatures matching the criteria', () => {
            const damageWith = (knockedOutTemplateId: string) => runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'dark-revenge-attacker'),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('dark-revenge-attacker-0', { fire: 1 }),
                    state => {
                        state.knockouts[0] = [{ instanceId: 'a', templateId: knockedOutTemplateId, turnNumber: 1, damageSource: 'attack' }];
                    },
                ),
            }).state.field.creatures[1][0].damageTaken;

            expect(damageWith('dark-creature')).to.equal(80, 'A Darkness creature was knocked out');
            expect(damageWith('sturdy-creature')).to.equal(20, 'A Fire creature was knocked out');
        });

        it('counts the opponent\'s knockouts when asked for the opponent\'s creatures', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'opponent-ko-attacker'),
                    StateBuilder.withCreatures(1, 'sturdy-creature'),
                    StateBuilder.withEnergy('opponent-ko-attacker-0', { fire: 1 }),
                    state => {
                        // The player's own losses do not count, the opponent's on the player's last turn (turn 0) do
                        state.knockouts[0] = [{ instanceId: 'a', templateId: 'basic-creature', turnNumber: 1, damageSource: 'attack' }];
                        state.knockouts[1] = [{ instanceId: 'b', templateId: 'basic-creature', turnNumber: 0, damageSource: 'attack' }];
                    },
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(80);
        });

        it('works for the second player counting from their own side', () => {
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage(), new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sturdy-creature'),
                    StateBuilder.withCreatures(1, 'revenge-attacker'),
                    StateBuilder.withEnergy('revenge-attacker-1', { fire: 1 }),
                    state => {
                        // On turn 3 the opponent's last turn is turn 2
                        state.knockouts[1] = [{ instanceId: 'a', templateId: 'basic-creature', turnNumber: 2, damageSource: 'attack' }];
                    },
                ),
            });

            expect(state.field.creatures[0][0].damageTaken).to.equal(80);
        });
    });

    describe('windows', () => {
        /** Damage dealt on turn 4 (player 0) by `templateId` given a knockout of the player's creature on `knockoutTurn` */
        const damageOnTurn4 = (templateId: string, knockoutTurn: number) => runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withTurnNumber(4),
                StateBuilder.withCreatures(0, templateId),
                StateBuilder.withCreatures(1, 'sturdy-creature'),
                StateBuilder.withEnergy(`${templateId}-0`, { fire: 1 }),
                state => {
                    state.knockouts[0] = [{ instanceId: 'a', templateId: 'basic-creature', turnNumber: knockoutTurn, damageSource: 'attack' }];
                },
            ),
        }).state.field.creatures[1][0].damageTaken;

        it('the opponent\'s last turn is the turn just before', () => {
            expect(damageOnTurn4('revenge-attacker', 3)).to.equal(80);
            expect(damageOnTurn4('revenge-attacker', 2)).to.equal(20, 'The player\'s own last turn is not the opponent\'s');
            expect(damageOnTurn4('revenge-attacker', 1)).to.equal(20, 'The opponent\'s turn before last is too old');
            expect(damageOnTurn4('revenge-attacker', 4)).to.equal(20, 'This turn is not the opponent\'s last turn');
        });

        it('the player\'s own last turn is the one a round before this one', () => {
            expect(damageOnTurn4('own-turn-attacker', 2)).to.equal(80);
            expect(damageOnTurn4('own-turn-attacker', 3)).to.equal(20, 'The opponent\'s turn is not the player\'s');
            expect(damageOnTurn4('own-turn-attacker', 0)).to.equal(20, 'Two turns back is too old');
            expect(damageOnTurn4('own-turn-attacker', 4)).to.equal(20, 'This turn is not the last one');
        });

        it('this turn is only the current turn', () => {
            expect(damageOnTurn4('this-turn-attacker', 4)).to.equal(80);
            expect(damageOnTurn4('this-turn-attacker', 3)).to.equal(20);
            expect(damageOnTurn4('this-turn-attacker', 2)).to.equal(20);
        });

        it('the whole game counts knockouts from any turn', () => {
            expect(damageOnTurn4('scaling-attacker', 0)).to.equal(60);
            expect(damageOnTurn4('scaling-attacker', 4)).to.equal(60);
        });
    });

    describe('from a handler view', () => {
        const view = (...customizers: Parameters<typeof HandlerDataBuilder.default>) => HandlerDataBuilder.default(
            data => {
                data.turn = 0;
                data.turnCounter.turnNumber = 4;
                data.knockouts[0] = [
                    { instanceId: 'a', templateId: 'basic-creature', turnNumber: 3, damageSource: 'attack' },
                    { instanceId: 'b', templateId: 'basic-creature', turnNumber: 1, damageSource: 'effect' },
                ];
                data.knockouts[1] = [{ instanceId: 'c', templateId: 'basic-creature', turnNumber: 2, damageSource: 'attack' }];
            },
            ...customizers,
        );
        const evaluate = (value: EffectValue, sourcePlayer: number = 0) => getEffectValueFromView(value, view(), mockRepository, sourcePlayer);

        it('is known ahead of time', () => {
            expect(isResolvableFromView(ownKnockouts({ type: 'game' }))).to.be.true;
        });

        it('counts the knockouts in the window', () => {
            expect(evaluate(ownKnockouts({ type: 'game' }, 'any'))).to.equal(2);
            expect(evaluate(ownKnockouts({ type: 'game' }))).to.equal(1, 'Only the knockout by an attack');
            expect(evaluate(ownKnockouts(opponentLastTurn))).to.equal(1);
            expect(evaluate(ownKnockouts({ type: 'last-turn', of: 'self' }, 'any'))).to.equal(0);
            expect(evaluate(ownKnockouts({ type: 'this-turn' }, 'any'))).to.equal(0);
        });

        it('counts from the point of view of the source player', () => {
            expect(evaluate(ownKnockouts({ type: 'game' }), 1)).to.equal(1);
            // Player 0 has the current turn 4, so player 1's own last turn was 3 and the opponent's (player 0's) was 2
            expect(evaluate(ownKnockouts(opponentLastTurn), 1)).to.equal(1);
            expect(evaluate(ownKnockouts({ type: 'last-turn', of: 'self' }, 'any'), 1)).to.equal(0);
        });
    });
});
