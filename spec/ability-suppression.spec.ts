import { expect } from 'chai';
import { ControllerState } from '@cards-ts/core';
import { Controllers } from '../src/controllers/controllers.js';
import { PassiveEffect } from '../src/controllers/effect-controller.js';
import { ActionValidator } from '../src/effects/action-validator.js';
import { getPassiveEffectsInEffect, isAbilityActive, PassiveScope } from '../src/effects/position-gate.js';
import { AttackResponseMessage, EndTurnResponseMessage, EvolveResponseMessage, PlayCardResponseMessage, UseAbilityResponseMessage } from '../src/messages/response/index.js';
import { CreatureAbility, Trigger } from '../src/repository/card-types.js';
import { Effect, ModifierEffect } from '../src/repository/effect-types.js';
import { getEffectiveMaxHp } from '../src/utils/effective-hp.js';
import { HandlerDataBuilder } from './helpers/handler-data-builder.js';
import { StateBuilder } from './helpers/state-builder.js';
import { expectRejected, runTestGame } from './helpers/test-helpers.js';
import { constant, creatureCard, damageOn, itemCard, passiveAbility, passiveItem, testCreature, whileInPlay } from './helpers/card-fixtures.js';
import { MockCardRepository } from './mock-repository.js';

describe('Ability suppression', () => {
    const suppressOpponent: ModifierEffect = { type: 'ability-suppression', target: { player: 'opponent' }, duration: whileInPlay };
    const healSelf = { type: 'hp', amount: constant(20), target: { type: 'fixed', player: 'self', position: 'source' }, operation: 'heal' } as const;
    const hitOpponent = { type: 'hp', amount: constant(20), target: { type: 'fixed', player: 'opponent', position: 'active' }, operation: 'damage' } as const;
    const triggered = (name: string, trigger: Exclude<Trigger, { type: 'passive' }>, effects: Effect[]) => ({ name, trigger, effects }) as CreatureAbility;

    const repository = new MockCardRepository({
        creatures: {
            plain: testCreature('plain'),
            // "Your opponent's Pokemon have no Abilities"
            quiet: testCreature('quiet', { ability: passiveAbility('Quiet', suppressOpponent) }),
            // The same, from a stage 1 that evolves from the plain 'quiet-basic'
            // Alolan Muk: "Basic Pokemon in play (both yours and your opponent's) have no Abilities."
            muk: testCreature('muk', { previousStageName: 'Plain', ability: passiveAbility('Power of Alchemy', {
                type: 'ability-suppression', target: { fieldCriteria: { cardCriteria: { stage: 0 }}}, duration: whileInPlay,
            }) }),
            'quiet-basic': testCreature('quiet-basic', { name: 'Quiet Basic' }),
            'quiet-evolved': testCreature('quiet-evolved', { previousStageName: 'Quiet Basic', ability: passiveAbility('Quiet', suppressOpponent) }),
            brute: testCreature('brute', { attacks: [{ name: 'Smash', damage: 40, energyRequirements: [] }] }),
            healer: testCreature('healer', { name: 'Healer', ability: triggered('Mend', { type: 'manual', unlimited: false }, [ healSelf ]) }),
            'healer-evolved': testCreature('healer-evolved', { previousStageName: 'Healer', ability: triggered('Mend', { type: 'manual', unlimited: false }, [ healSelf ]) }),
            'eot-healer': testCreature('eot-healer', { ability: triggered('Recover', { type: 'end-of-turn' }, [ healSelf ]) }),
            thorns: testCreature('thorns', { ability: triggered('Mend Up', { type: 'damaged' }, [ healSelf ]) }),
            greeter: testCreature('greeter', { ability: triggered('Greet', { type: 'on-play' }, [ hitOpponent ]) }),
            armored: testCreature('armored', { ability: passiveAbility('Armor', {
                type: 'damage-reduction', amount: constant(10), damageSource: { player: 'opponent' }, target: { isSource: true }, duration: whileInPlay,
            }) }),
            fortified: testCreature('fortified', { maxHp: 100, ability: passiveAbility('Vitality', { type: 'hp-bonus', amount: constant(50), target: { isSource: true }, duration: whileInPlay }) }),
        },
        items: {
            // "During this turn, your Pokemon have no Abilities" - on yourself, so the lasting of it can be seen
            gag: passiveItem('gag', { type: 'ability-suppression', target: { player: 'self' }, duration: { type: 'until-end-of-turn' }}),
        },
        tools: {
            'heal-tool': { templateId: 'heal-tool', name: 'Heal Tool', trigger: { type: 'end-of-turn' }, effects: [{ ...healSelf, amount: constant(10) }] },
            'hp-tool': { templateId: 'hp-tool', name: 'HP Tool', effects: [{ type: 'passive', modifier: { type: 'hp-bonus', amount: constant(30), target: { player: 'self' }, duration: { type: 'while-in-play' }}}] },
        },
        stadiums: {
            arena: { templateId: 'arena', name: 'Arena', effects: [{ type: 'passive', modifier: { type: 'hp-bonus', amount: constant(20), target: {}, duration: whileInPlay }}] },
        },
    });

    const scopeOf = (state: ControllerState<Controllers>): PassiveScope => ({
        registered: state.effects.activePassiveEffects,
        creatures: state.field.creatures,
        attachedEnergy: state.energy.attachedEnergyByInstance,
    });
    const abilityActive = (state: ControllerState<Controllers>, playerId: number, fieldIndex = 0) => isAbilityActive(scopeOf(state), repository, playerId, fieldIndex);
    const maxHpOf = (state: ControllerState<Controllers>, playerId: number, fieldIndex = 0) => getEffectiveMaxHp(
        repository,
        getPassiveEffectsInEffect(state.effects.activePassiveEffects.filter(effect => effect.effect.type === 'hp-bonus'), scopeOf(state), repository),
        state.energy.attachedEnergyByInstance,
        state.field.creatures[playerId][fieldIndex],
        playerId,
        fieldIndex,
    );
    const settled = (stateCustomizer: ReturnType<typeof StateBuilder.combine>) => runTestGame({ actions: [], customRepository: repository, stateCustomizer }).state;

    describe('manual abilities', () => {
        const healerBoard = (opposing: string) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'healer'),
            StateBuilder.withCreatures(1, opposing),
            StateBuilder.withDamage('healer-0', 50),
        );

        it('should be usable when nothing suppresses it', () => {
            const { state } = runTestGame({ actions: [ new UseAbilityResponseMessage(0) ], customRepository: repository, stateCustomizer: healerBoard('plain') });

            expect(damageOn(state, 0)).to.equal(30);
        });

        it('should be rejected while the opponent has a suppressor', () => {
            const { state } = runTestGame({
                actions: [ expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
                customRepository: repository,
                stateCustomizer: healerBoard('quiet'),
            });

            expect(damageOn(state, 0)).to.equal(50);
        });

        it('should be usable again once the suppression ends', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('gag', 'item'),
                    expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability'),
                    new EndTurnResponseMessage(),
                    new EndTurnResponseMessage(),
                    new UseAbilityResponseMessage(0),
                ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(healerBoard('plain'), StateBuilder.withHand(0, [ itemCard('gag') ])),
            });

            expect(damageOn(state, 0)).to.equal(30);
        });

        it('should not stop the creature attacking', () => {
            const { state } = runTestGame({ actions: [ new AttackResponseMessage(0) ], customRepository: repository, stateCustomizer: healerBoard('quiet') });

            expect(damageOn(state, 1)).to.equal(10);
        });
    });

    describe('triggered abilities', () => {
        const turnEndedWith = (opposing: string) => runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'eot-healer'),
                StateBuilder.withCreatures(1, opposing),
                StateBuilder.withDamage('eot-healer-0', 50),
            ),
        }).state;

        it('should fire at the end of the turn when nothing suppresses it', () => {
            expect(damageOn(turnEndedWith('plain'), 0)).to.equal(30);
        });

        it('should not fire at the end of the turn while suppressed', () => {
            expect(damageOn(turnEndedWith('quiet'), 0)).to.equal(50);
        });

        const playGreeter = (opposing: string) => runTestGame({
            actions: [ new PlayCardResponseMessage('greeter', 'creature') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'plain'),
                StateBuilder.withCreatures(1, opposing),
                StateBuilder.withHand(0, [ creatureCard('greeter') ]),
            ),
        }).state;

        it('should fire when played when nothing suppresses it', () => {
            expect(damageOn(playGreeter('plain'), 1)).to.equal(20);
        });

        it('should not fire when played while suppressed', () => {
            const state = playGreeter('quiet');

            expect(state.field.creatures[0]).to.have.length(2, 'Should have been played');
            expect(damageOn(state, 1)).to.equal(0);
        });

        const damaged = (opposingBench: string) => runTestGame({
            actions: [ new EndTurnResponseMessage(), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'thorns'),
                StateBuilder.withCreatures(1, 'brute', [ opposingBench ]),
            ),
        }).state;

        it('should fire when damaged when nothing suppresses it', () => {
            expect(damageOn(damaged('plain'), 0)).to.equal(20);
        });

        it('should not fire when damaged while suppressed, by a suppressor anywhere on the opposing field', () => {
            expect(damageOn(damaged('quiet'), 0)).to.equal(40);
        });
    });

    describe('passive abilities', () => {
        const attacked = (opposing: string) => runTestGame({
            actions: [ new EndTurnResponseMessage(), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'armored'),
                StateBuilder.withCreatures(1, opposing === 'quiet' ? 'quiet' : 'brute', [ 'brute' ]),
            ),
        }).state;

        it('should reduce damage when nothing suppresses it', () => {
            expect(damageOn(attacked('brute'), 0)).to.equal(30);
        });

        it('should not reduce damage while suppressed', () => {
            // The suppressor attacks too, for 10
            expect(damageOn(attacked('quiet'), 0)).to.equal(10);
        });

        it('should stop applying to a passive that was registered before the suppressor came into play', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('quiet', 'creature'), new EndTurnResponseMessage(), new EndTurnResponseMessage() ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'plain'),
                    StateBuilder.withCreatures(1, 'fortified'),
                    StateBuilder.withHand(0, [ creatureCard('quiet') ]),
                ),
            });

            expect(maxHpOf(state, 1)).to.equal(100);
        });

        describe('hp bonus', () => {
            it('should apply when nothing suppresses it', () => {
                expect(maxHpOf(settled(StateBuilder.combine(StateBuilder.withCreatures(0, 'fortified'), StateBuilder.withCreatures(1, 'plain'))), 0)).to.equal(150);
            });

            it('should not apply while suppressed', () => {
                expect(maxHpOf(settled(StateBuilder.combine(StateBuilder.withCreatures(0, 'fortified'), StateBuilder.withCreatures(1, 'quiet'))), 0)).to.equal(100);
            });

            it('should apply again once the suppressor is gone, as it is read when queried', () => {
                const state = settled(StateBuilder.combine(StateBuilder.withCreatures(0, 'fortified'), StateBuilder.withCreatures(1, 'quiet')));
                const suppressor = state.effects.activePassiveEffects.find(effect => effect.effect.type === 'ability-suppression')!;
                state.effects.activePassiveEffects = state.effects.activePassiveEffects.filter(effect => effect !== suppressor);

                expect(maxHpOf(state, 0)).to.equal(150);
                state.effects.activePassiveEffects.push(suppressor);
                expect(maxHpOf(state, 0)).to.equal(100);
            });
        });
    });

    describe('what is not an ability', () => {
        it('should keep a Tool\'s passive and trigger working on a suppressed creature', () => {
            const board = (opposing: string) => StateBuilder.combine(
                StateBuilder.withCreatures(0, 'fortified'),
                StateBuilder.withCreatures(1, opposing),
                StateBuilder.withTool('fortified-0', 'hp-tool'),
            );

            expect(maxHpOf(settled(board('plain')), 0)).to.equal(180);
            expect(maxHpOf(settled(board('quiet')), 0)).to.equal(130, 'Only the ability\'s 50 should have gone');
        });

        it('should keep a Tool\'s trigger working on a suppressed creature', () => {
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'eot-healer'),
                    StateBuilder.withCreatures(1, 'quiet'),
                    StateBuilder.withTool('eot-healer-0', 'heal-tool'),
                    StateBuilder.withDamage('eot-healer-0', 50),
                ),
            });

            expect(damageOn(state, 0)).to.equal(40, 'The tool\'s 10 but not the ability\'s 20');
        });

        it('should keep a Stadium\'s passive working for a suppressed creature', () => {
            const state = settled(StateBuilder.combine(
                StateBuilder.withCreatures(0, 'fortified'),
                StateBuilder.withCreatures(1, 'quiet'),
                StateBuilder.withStadium('arena', 1),
            ));

            expect(maxHpOf(state, 0)).to.equal(120);
        });
    });

    describe('what is suppressed', () => {
        const healers = HandlerDataBuilder.combine(
            HandlerDataBuilder.withCreatures(0, 'healer', [ 'healer' ]),
            HandlerDataBuilder.withCreatures(1, 'plain'),
            HandlerDataBuilder.withDamage(0, 0, 50),
            HandlerDataBuilder.withDamage(0, 1, 50),
        );
        const suppressedBy = (modifier: ModifierEffect, sourcePlayer = 1) => {
            const handlerData = HandlerDataBuilder.default(healers);
            // As from a supporter: not tied to a creature
            const passive: PassiveEffect = { id: 'suppression', sourcePlayer, effectName: 'Suppression', effect: modifier, duration: modifier.duration, createdTurn: 1 };
            handlerData.effects.activePassiveEffects.push(passive);
            return (position: number) => ActionValidator.canUseAbility(handlerData, repository, 0, position);
        };

        it('should suppress only the opponent\'s creatures with `player: opponent`', () => {
            const canUse = suppressedBy({ type: 'ability-suppression', target: { player: 'opponent' }, duration: whileInPlay });

            expect([ canUse(0), canUse(1) ]).to.deep.equal([ false, false ]);
            const fromOtherSide = suppressedBy({ type: 'ability-suppression', target: { player: 'opponent' }, duration: whileInPlay }, 0);
            expect([ fromOtherSide(0), fromOtherSide(1) ]).to.deep.equal([ true, true ]);
        });

        it('should suppress only the creatures a position selects', () => {
            const canUse = suppressedBy({ type: 'ability-suppression', target: { player: 'opponent', position: 'active' }, duration: whileInPlay });

            expect([ canUse(0), canUse(1) ]).to.deep.equal([ false, true ]);
        });

        it('should suppress only the creatures that match field criteria', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'healer', [ 'healer-evolved' ]),
                HandlerDataBuilder.withCreatures(1, 'plain'),
                HandlerDataBuilder.withDamage(0, 0, 50),
                HandlerDataBuilder.withDamage(0, 1, 50),
            );
            const modifier: ModifierEffect = { type: 'ability-suppression', target: { player: 'opponent', fieldCriteria: { cardCriteria: { names: [ 'Healer' ] }}}, duration: whileInPlay };
            handlerData.effects.activePassiveEffects.push({ id: 's', sourcePlayer: 1, effectName: 'Suppression', effect: modifier, duration: modifier.duration, createdTurn: 1 });

            expect(ActionValidator.canUseAbility(handlerData, repository, 0, 0)).to.be.false;
            expect(ActionValidator.canUseAbility(handlerData, repository, 0, 1)).to.be.true;
        });

        it('should not be able to be used by anything without a creature there', () => {
            expect(isAbilityActive(scopeOf(settled(StateBuilder.withCreatures(0, 'plain'))), repository, 0, 3)).to.be.false;
        });
    });

    describe('a suppressor of every Basic creature (Alolan Muk)', () => {
        const board = StateBuilder.combine(StateBuilder.withCreatures(0, 'muk', [ 'healer' ]), StateBuilder.withCreatures(1, 'healer', [ 'healer-evolved' ]));

        it('should suppress the Basic creatures of both players, wherever they are, but not other stages', () => {
            const state = settled(board);

            expect(abilityActive(state, 0, 1), 'own bench Basic').to.be.false;
            expect(abilityActive(state, 1, 0), 'opposing active Basic').to.be.false;
            expect(abilityActive(state, 1, 1), 'opposing Stage 1').to.be.true;
            expect(abilityActive(state, 0, 0), 'Muk itself is a Stage 1').to.be.true;
        });
    });

    describe('suppressors that are themselves suppressed', () => {
        it('should leave two creatures that suppress each other both suppressed', () => {
            const state = settled(StateBuilder.combine(StateBuilder.withCreatures(0, 'quiet'), StateBuilder.withCreatures(1, 'quiet')));

            expect(abilityActive(state, 0)).to.be.false;
            expect(abilityActive(state, 1)).to.be.false;
        });

        it('should have a suppressed suppressor go on suppressing', () => {
            // Player 0's suppressor suppresses player 1's, which still suppresses player 0's healer on the bench
            const state = settled(StateBuilder.combine(StateBuilder.withCreatures(0, 'quiet', [ 'healer' ]), StateBuilder.withCreatures(1, 'quiet')));

            expect(abilityActive(state, 1)).to.be.false;
            expect(abilityActive(state, 0, 1)).to.be.false;
        });

        it('should give the same answer whichever order the suppressors were registered in', () => {
            const state = settled(StateBuilder.combine(StateBuilder.withCreatures(0, 'quiet'), StateBuilder.withCreatures(1, 'quiet')));
            state.effects.activePassiveEffects.reverse();

            expect([ abilityActive(state, 0), abilityActive(state, 1) ]).to.deep.equal([ false, false ]);
        });
    });

    describe('evolution', () => {
        it('should keep a creature suppressed when it evolves', () => {
            const { state } = runTestGame({
                actions: [ new EvolveResponseMessage('healer-evolved', 0), expectRejected(new UseAbilityResponseMessage(0), 'Cannot use ability') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'healer'),
                    StateBuilder.withCreatures(1, 'quiet'),
                    StateBuilder.withTurnNumber(5),
                    StateBuilder.withHand(0, [ creatureCard('healer-evolved') ]),
                    StateBuilder.withDamage('healer-0', 50),
                ),
            });

            expect(state.field.creatures[0][0].evolutionStack).to.have.length(2);
            expect(damageOn(state, 0)).to.equal(50);
        });

        it('should start suppressing when a creature evolves into a suppressor', () => {
            const { state } = runTestGame({
                actions: [ new EvolveResponseMessage('quiet-evolved', 0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'quiet-basic'),
                    StateBuilder.withCreatures(1, 'armored'),
                    StateBuilder.withTurnNumber(5),
                    StateBuilder.withHand(0, [ creatureCard('quiet-evolved') ]),
                ),
            });

            expect(abilityActive(state, 1)).to.be.false;
        });
    });
});
