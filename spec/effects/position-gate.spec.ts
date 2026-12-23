import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { AttachEnergyResponseMessage } from '../../src/messages/response/attach-energy-response-message.js';
import { AttackResponseMessage } from '../../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../../src/messages/response/end-turn-response-message.js';
import { PlayCardResponseMessage } from '../../src/messages/response/play-card-response-message.js';
import { RetreatResponseMessage } from '../../src/messages/response/retreat-response-message.js';
import { SelectActiveCardResponseMessage } from '../../src/messages/response/select-active-card-response-message.js';
import { UseAbilityResponseMessage } from '../../src/messages/response/use-ability-response-message.js';
import { ActionValidator } from '../../src/effects/action-validator.js';
import { getPassiveEffectsInEffect } from '../../src/effects/position-gate.js';
import { CreatureAbility, CreatureData, Trigger } from '../../src/repository/card-types.js';
import { FieldPosition } from '../../src/repository/targets/field-target.js';
import { ModifierEffect } from '../../src/repository/effect-types.js';
import { Controllers } from '../../src/controllers/controllers.js';
import { getCurrentTemplateId } from '../../src/utils/field-card-utils.js';
import { getEffectiveMaxHp } from '../../src/utils/effective-hp.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { HandlerDataBuilder } from '../helpers/handler-data-builder.js';
import { expectRejected, runTestGame } from '../helpers/test-helpers.js';
import { MockCardRepository } from '../mock-repository.js';

describe('Abilities gated by the position of their creature', () => {
    const creature = (templateId: string, ability?: CreatureAbility, overrides: Partial<CreatureData> = {}): CreatureData => ({
        templateId,
        name: templateId,
        maxHp: 200,
        type: 'water',
        weakness: 'grass',
        retreatCost: 1,
        attacks: [{ name: 'Splash', damage: 20, energyRequirements: [{ type: 'water', amount: 1 }] }],
        ...(ability && { ability }),
        ...overrides,
    });

    const healSelf = { type: 'hp', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'self', position: 'source' }, operation: 'heal' } as const;
    const hitOpponent = { type: 'hp', amount: { type: 'constant', value: 20 }, target: { type: 'fixed', player: 'opponent', position: 'active' }, operation: 'damage' } as const;
    // A triggered ability that heals its own creature by 20 (or, for a creature only just played, damages the opponent's active)
    const healing = (trigger: Exclude<Trigger, { type: 'passive' }>, requiredPosition?: FieldPosition) => ({
        name: 'Gated Heal', trigger, effects: [ trigger.type === 'on-play' ? hitOpponent : healSelf ], ...(requiredPosition && { requiredPosition }),
    }) as CreatureAbility;
    const passive = (modifier: ModifierEffect, requiredPosition: FieldPosition): CreatureAbility => ({
        name: 'Gated Passive', trigger: { type: 'passive' }, requiredPosition, effects: [{ type: 'passive', modifier }],
    });

    const whileInPlay = { type: 'while-in-play' } as const;

    const repository = new MockCardRepository({
        creatures: {
            plain: creature('plain'),
            'plain-reserve': creature('plain-reserve'),
            // "Once during your turn, if this creature is in the Active Spot / on your Bench, you may ..."
            'manual-active': creature('manual-active', healing({ type: 'manual', unlimited: false }, 'active')),
            'manual-bench': creature('manual-bench', healing({ type: 'manual', unlimited: false }, 'bench')),
            // "As long as this creature is on your Bench, attacks used by your Active do +30 damage"
            cheerer: creature('cheerer', passive({ type: 'damage-boost', amount: { type: 'constant', value: 30 }, damageSource: { player: 'self', position: 'active' }, target: { player: 'opponent' }, duration: whileInPlay }, 'bench')),
            // "As long as this creature is in the Active Spot, it gets +40 HP"
            sentinel: creature('sentinel', passive({ type: 'hp-bonus', amount: { type: 'constant', value: 40 }, target: { isSource: true }, duration: whileInPlay }, 'active'), { maxHp: 100 }),
            // "As long as this creature is in the Active Spot, your opponent can't play Supporter cards"
            spellbinder: creature('spellbinder', passive({ type: 'prevent-playing', cardTypes: [ 'supporter' ], target: 'opponent', duration: whileInPlay }, 'active')),
            'end-of-turn-active': creature('end-of-turn-active', healing({ type: 'end-of-turn' }, 'active')),
            'end-of-turn-bench': creature('end-of-turn-bench', healing({ type: 'end-of-turn' }, 'bench')),
            'end-of-turn-anywhere': creature('end-of-turn-anywhere', healing({ type: 'end-of-turn' })),
            'start-of-turn-active': creature('start-of-turn-active', healing({ type: 'start-of-turn', ownTurnOnly: true }, 'active')),
            'checkup-active': creature('checkup-active', healing({ type: 'on-checkup' }, 'active')),
            'damaged-active': creature('damaged-active', healing({ type: 'damaged' }, 'active')),
            'damaged-bench': creature('damaged-bench', healing({ type: 'damaged' }, 'bench')),
            'damaged-anywhere': creature('damaged-anywhere', healing({ type: 'damaged' })),
            // Its attack does 20 damage to each of the opponent's benched creatures
            'bench-sniper': creature('bench-sniper', undefined, { attacks: [{
                name: 'Bench Snipe',
                damage: 0,
                energyRequirements: [{ type: 'water', amount: 1 }],
                effects: [{ type: 'hp', operation: 'damage', amount: { type: 'constant', value: 20 }, target: { type: 'all-matching', criteria: { player: 'opponent', location: 'field', position: 'bench' }}}],
            }] }),
            'attachment-active': creature('attachment-active', healing({ type: 'energy-attachment' }, 'active')),
            'on-play-bench': creature('on-play-bench', healing({ type: 'on-play' }, 'bench')),
            'on-play-active': creature('on-play-active', healing({ type: 'on-play' }, 'active')),
            'on-attack-active': creature('on-attack-active', healing({ type: 'on-attack' }, 'active')),
            'on-attack-bench': creature('on-attack-bench', healing({ type: 'on-attack' }, 'bench')),
            'on-retreat-active': creature('on-retreat-active', healing({ type: 'on-retreat' }, 'active')),
            'on-retreat-bench': creature('on-retreat-bench', healing({ type: 'on-retreat' }, 'bench')),
        },
        supporters: {
            'nothing-supporter': { templateId: 'nothing-supporter', name: 'Nothing Supporter', effects: [] },
        },
    });

    const find = (state: ControllerState<Controllers>, playerId: number, templateId: string) => {
        const fieldIndex = state.field.creatures[playerId].findIndex(card => getCurrentTemplateId(card) === templateId);
        return { fieldIndex, card: state.field.creatures[playerId][fieldIndex] };
    };
    const damageOn = (state: ControllerState<Controllers>, playerId: number, templateId: string) => find(state, playerId, templateId).card.damageTaken;
    const maxHpOf = (state: ControllerState<Controllers>, playerId: number, templateId: string) => {
        const { fieldIndex, card } = find(state, playerId, templateId);
        const inEffect = getPassiveEffectsInEffect(state.effects.activePassiveEffects, { registered: state.effects.activePassiveEffects, creatures: state.field.creatures, attachedEnergy: state.energy.attachedEnergyByInstance }, repository);
        return getEffectiveMaxHp(repository, inEffect, state.energy.attachedEnergyByInstance, card, playerId, fieldIndex);
    };

    describe('manual abilities', () => {
        // The creature with the ability is damaged so that its heal has something to do
        const canUse = (active: string, bench: string[], position: number) => ActionValidator.canUseAbility(
            HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, active, bench),
                HandlerDataBuilder.withCreatures(1, 'plain'),
                HandlerDataBuilder.withDamage(0, position, 50),
            ),
            repository, 0, position,
        );

        it('should be usable only in the required position', () => {
            expect(canUse('manual-active', [ 'plain' ], 0)).to.be.true;
            expect(canUse('plain', [ 'manual-active' ], 1)).to.be.false;
            expect(canUse('manual-bench', [ 'plain' ], 0)).to.be.false;
            expect(canUse('plain', [ 'manual-bench' ], 1)).to.be.true;
        });

        it('should apply when used in the required position', () => {
            const { state } = runTestGame({
                actions: [ new UseAbilityResponseMessage(1) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'manual-bench' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withDamage('manual-bench-0-0', 50),
                ),
            });

            expect(damageOn(state, 0, 'manual-bench')).to.equal(30);
        });

        it('should be rejected when used outside the required position', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new UseAbilityResponseMessage(1), 'Cannot use ability') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'manual-active' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withDamage('manual-active-0-0', 50),
                ),
            });

            expect(damageOn(state, 0, 'manual-active')).to.equal(50);
        });

        it('should become usable once the creature retreats to the bench', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0), new UseAbilityResponseMessage(1) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'manual-bench', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('manual-bench-0', { water: 1 }),
                    StateBuilder.withDamage('manual-bench-0', 50),
                ),
            });

            expect(find(state, 0, 'manual-bench').fieldIndex).to.equal(1, 'Should have retreated');
            expect(damageOn(state, 0, 'manual-bench')).to.equal(30);
        });

        it('should stop being usable once the creature retreats to the bench', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0), expectRejected(new UseAbilityResponseMessage(1), 'Cannot use ability') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'manual-active', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('manual-active-0', { water: 1 }),
                    StateBuilder.withDamage('manual-active-0', 50),
                ),
            });

            expect(find(state, 0, 'manual-active').fieldIndex).to.equal(1, 'Should have retreated');
            expect(damageOn(state, 0, 'manual-active')).to.equal(50);
        });
    });

    describe('passive abilities', () => {
        it('should boost the active\'s attacks while the creature is benched', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'cheerer' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('plain-0', { water: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(50);
        });

        it('should not boost attacks while the creature is active', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'cheerer', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('cheerer-0', { water: 1 }),
                ),
            });

            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
        });

        it('should start applying once the creature retreats to the bench', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0), new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'cheerer', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('cheerer-0', { water: 1 }),
                    StateBuilder.withEnergy('plain-0-0', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('plain', 'Should have retreated');
            expect(state.field.creatures[1][0].damageTaken).to.equal(50);
        });

        it('should stop applying once the creature is switched into the active spot', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0), new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain', [ 'cheerer' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('plain-0', { water: 1 }),
                    StateBuilder.withEnergy('cheerer-0-0', { water: 1 }),
                ),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('cheerer', 'Should have retreated');
            expect(state.field.creatures[1][0].damageTaken).to.equal(20);
        });

        it('should apply to the creature itself only while it is active', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'sentinel', [ 'plain' ]),
                    StateBuilder.withCreatures(1, 'sentinel'),
                    StateBuilder.withEnergy('sentinel-0', { water: 1 }),
                ),
            });

            expect(maxHpOf(state, 1, 'sentinel')).to.equal(140, 'The active creature should get the bonus');
            expect(find(state, 0, 'sentinel').fieldIndex).to.equal(1, 'Should have retreated');
            expect(maxHpOf(state, 0, 'sentinel')).to.equal(100, 'The retreated creature should lose the bonus');
        });

        it('should start applying once the creature is promoted to the active spot', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain'),
                    StateBuilder.withCreatures(1, 'plain', [ 'sentinel' ]),
                    StateBuilder.withEnergy('plain-0', { water: 1 }),
                    StateBuilder.withDamage('plain-1', 190),
                ),
            });

            expect(state.points[0]).to.equal(1, 'Should have knocked out the active');
            expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('sentinel', 'Should have been promoted');
            expect(maxHpOf(state, 1, 'sentinel')).to.equal(140);
        });

        it('should prevent the opponent playing supporters only while the creature is active', () => {
            const play = (active: string, bench: string[], prevented: boolean) => runTestGame({
                actions: [ prevented
                    ? expectRejected(new PlayCardResponseMessage('nothing-supporter', 'supporter'), 'Playing this card type is prevented')
                    : new PlayCardResponseMessage('nothing-supporter', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain'),
                    StateBuilder.withCreatures(1, active, bench),
                    StateBuilder.withHand(0, [{ templateId: 'nothing-supporter', type: 'supporter' }]),
                ),
            }).state;

            expect(play('spellbinder', [ 'plain' ], true).hand[0]).to.have.length(1, 'Should not have played the supporter');
            expect(play('plain', [ 'spellbinder' ], false).hand[0]).to.have.length(0, 'Should have played the supporter');
        });
    });

    describe('end-of-turn triggers', () => {
        const endTurn = (active: string, bench: string[], damaged: string) => runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, active, bench),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withDamage(damaged, 50),
            ),
        }).state;

        it('should trigger in the required position', () => {
            expect(damageOn(endTurn('end-of-turn-active', [ 'plain' ], 'end-of-turn-active-0'), 0, 'end-of-turn-active')).to.equal(30);
            expect(damageOn(endTurn('plain', [ 'end-of-turn-bench' ], 'end-of-turn-bench-0-0'), 0, 'end-of-turn-bench')).to.equal(30);
        });

        it('should not trigger outside the required position', () => {
            expect(damageOn(endTurn('plain', [ 'end-of-turn-active' ], 'end-of-turn-active-0-0'), 0, 'end-of-turn-active')).to.equal(50);
            expect(damageOn(endTurn('end-of-turn-bench', [ 'plain' ], 'end-of-turn-bench-0'), 0, 'end-of-turn-bench')).to.equal(50);
        });

        it('should trigger anywhere on the field without a required position', () => {
            expect(damageOn(endTurn('plain', [ 'end-of-turn-anywhere' ], 'end-of-turn-anywhere-0-0'), 0, 'end-of-turn-anywhere')).to.equal(30);
        });

        it('should follow the creature as it retreats', () => {
            const { state } = runTestGame({
                actions: [ new RetreatResponseMessage(0), new EndTurnResponseMessage() ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'end-of-turn-active', [ 'end-of-turn-bench' ]),
                    StateBuilder.withCreatures(1, 'plain'),
                    StateBuilder.withEnergy('end-of-turn-active-0', { water: 1 }),
                    StateBuilder.withDamage('end-of-turn-active-0', 50),
                    StateBuilder.withDamage('end-of-turn-bench-0-0', 50),
                ),
            });

            expect(find(state, 0, 'end-of-turn-active').fieldIndex).to.equal(1, 'Should have retreated');
            expect(damageOn(state, 0, 'end-of-turn-active')).to.equal(50, 'The retreated creature should not trigger');
            expect(damageOn(state, 0, 'end-of-turn-bench')).to.equal(50, 'The creature switched in should not trigger');
        });
    });

    describe('start-of-turn triggers', () => {
        const startTurn = (active: string, bench: string[], damaged: string) => runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'plain'),
                StateBuilder.withCreatures(1, active, bench),
                StateBuilder.withDamage(damaged, 50),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            expect(damageOn(startTurn('start-of-turn-active', [ 'plain' ], 'start-of-turn-active-1'), 1, 'start-of-turn-active')).to.equal(30);
            expect(damageOn(startTurn('plain', [ 'start-of-turn-active' ], 'start-of-turn-active-1-0'), 1, 'start-of-turn-active')).to.equal(50);
        });
    });

    describe('checkup triggers', () => {
        const checkup = (active: string, bench: string[], damaged: string) => runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, active, bench),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withDamage(damaged, 50),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            expect(damageOn(checkup('checkup-active', [ 'plain' ], 'checkup-active-0'), 0, 'checkup-active')).to.equal(30);
            expect(damageOn(checkup('plain', [ 'checkup-active' ], 'checkup-active-0-0'), 0, 'checkup-active')).to.equal(50);
        });
    });

    describe('damaged triggers', () => {
        const attacked = (defender: string) => runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'plain'),
                StateBuilder.withCreatures(1, defender),
                StateBuilder.withEnergy('plain-0', { water: 1 }),
                StateBuilder.withDamage(`${defender}-1`, 50),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            expect(damageOn(attacked('damaged-active'), 1, 'damaged-active')).to.equal(50, 'Should take 20 and heal 20');
            expect(damageOn(attacked('damaged-bench'), 1, 'damaged-bench')).to.equal(70, 'Should take 20 without healing');
        });

        describe('when damaged on the bench', () => {
            const sniped = (benched: string) => runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'bench-sniper'),
                    StateBuilder.withCreatures(1, 'plain', [ benched ]),
                    StateBuilder.withEnergy('bench-sniper-0', { water: 1 }),
                    StateBuilder.withDamage(`${benched}-1-0`, 50),
                ),
            }).state;

            it('should not trigger an ability that requires the active spot', () => {
                expect(damageOn(sniped('damaged-active'), 1, 'damaged-active')).to.equal(70, 'Should take 20 without healing');
            });

            it('should trigger an ability without a required position', () => {
                expect(damageOn(sniped('damaged-anywhere'), 1, 'damaged-anywhere')).to.equal(50, 'Should take 20 and heal 20');
            });

            it('should trigger an ability that requires the bench', () => {
                expect(damageOn(sniped('damaged-bench'), 1, 'damaged-bench')).to.equal(50, 'Should take 20 and heal 20');
            });
        });
    });

    describe('energy attachment triggers', () => {
        const attach = (active: string, bench: string[], damaged: string) => runTestGame({
            actions: [ new AttachEnergyResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, active, bench),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withCurrentEnergy(0, 'water'),
                StateBuilder.withDamage(damaged, 50),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            expect(damageOn(attach('attachment-active', [ 'plain' ], 'attachment-active-0'), 0, 'attachment-active')).to.equal(30);
            expect(damageOn(attach('plain', [ 'attachment-active' ], 'attachment-active-0-0'), 0, 'attachment-active')).to.equal(50);
        });
    });

    describe('on-play triggers', () => {
        // A creature played from hand goes to the bench
        const play = (templateId: string) => runTestGame({
            actions: [ new PlayCardResponseMessage(templateId, 'creature') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'plain'),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withHand(0, [{ templateId, type: 'creature' }]),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            const onBench = play('on-play-bench');
            expect(find(onBench, 0, 'on-play-bench').fieldIndex).to.equal(1, 'Should have been played to the bench');
            expect(onBench.field.creatures[1][0].damageTaken).to.equal(20);

            const notActive = play('on-play-active');
            expect(find(notActive, 0, 'on-play-active').fieldIndex).to.equal(1, 'Should have been played to the bench');
            expect(notActive.field.creatures[1][0].damageTaken).to.equal(0);
        });
    });

    describe('on-attack triggers', () => {
        const attack = (attacker: string) => runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, attacker),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withEnergy(`${attacker}-0`, { water: 1 }),
                StateBuilder.withDamage(`${attacker}-0`, 50),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            expect(damageOn(attack('on-attack-active'), 0, 'on-attack-active')).to.equal(30);
            expect(damageOn(attack('on-attack-bench'), 0, 'on-attack-bench')).to.equal(50);
        });
    });

    describe('on-retreat triggers', () => {
        const retreat = (retreating: string) => runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, retreating, [ 'plain-reserve' ]),
                StateBuilder.withCreatures(1, 'plain'),
                StateBuilder.withEnergy(`${retreating}-0`, { water: 1 }),
                StateBuilder.withDamage(`${retreating}-0`, 50),
            ),
        }).state;

        it('should trigger only in the required position', () => {
            expect(damageOn(retreat('on-retreat-active'), 0, 'on-retreat-active')).to.equal(30);
            expect(damageOn(retreat('on-retreat-bench'), 0, 'on-retreat-bench')).to.equal(50);
        });
    });
});
