import { expect } from 'chai';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { AttackResponseMessage } from '../../../src/messages/response/attack-response-message.js';
import { MockCardRepository } from '../../mock-repository.js';
import { damageOn, itemCard, statusEffectsOf, testCreature } from '../../helpers/card-fixtures.js';
import { StatusEffectHandler } from '../../../src/effects/handlers/status-effect-handler.js';
import { CardPlayedEffectContext } from '../../../src/effects/effect-context.js';
import { StatusEffect } from '../../../src/repository/effect-types.js';
import { HandlerDataBuilder } from '../../helpers/handler-data-builder.js';
import { EndTurnResponseMessage } from '../../../src/messages/response/end-turn-response-message.js';
import { PlayCardResponseMessage } from '../../../src/messages/response/play-card-response-message.js';
import { SelectActiveCardResponseMessage } from '../../../src/messages/response/select-active-card-response-message.js';
import { getCurrentTemplateId } from '../../../src/utils/field-card-utils.js';

/** An attack effect that puts a condition on the opponent's active creature, or on one's own. */
const applyStatus = (condition: StatusEffect['condition'], player: 'self' | 'opponent' = 'opponent') => ({
    type: 'status' as const,
    condition,
    target: { type: 'fixed' as const, player, position: 'active' as const },
});

describe('Status Effect', () => {
    describe('canApply', () => {
        const handler = new StatusEffectHandler();
        const mockRepository = new MockCardRepository();

        it('should return true when there is a valid target', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'basic-creature', []),
                HandlerDataBuilder.withCreatures(1, 'basic-creature', []),
            );

            const effect: StatusEffect = {
                type: 'status',
                condition: 'poison',
                target: { type: 'fixed', player: 'opponent', position: 'active' },
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Status', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);
            
            expect(result).to.be.true;
        });

        it('should return false when there is no creature at target position (target resolution failure)', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'basic-creature', []),
            );

            const effect: StatusEffect = {
                type: 'status',
                condition: 'poison',
                target: { type: 'fixed', player: 'opponent', position: 'active' },
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Status', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);
            
            expect(result).to.be.false;
        });

        it('should return false when target is bench but no benched creatures exist (target resolution failure)', () => {
            const handlerData = HandlerDataBuilder.default(
                HandlerDataBuilder.withCreatures(0, 'basic-creature', []),
                HandlerDataBuilder.withCreatures(1, 'basic-creature', []),
            );

            const effect: StatusEffect = {
                type: 'status',
                condition: 'poison',
                target: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
            };

            const context = { type: 'card-played' as const, sourcePlayer: 0, effectName: 'Test Status', cardType: 'item' } as CardPlayedEffectContext;
            const result = handler.canApply(handlerData, effect, context, mockRepository);
            
            expect(result).to.be.false;
        });
    });

    it('should apply poison status (basic condition)', () => {
        const testRepository = new MockCardRepository({
            creatures: {
                'poison-creature': testCreature('poison-creature', {
                    maxHp: 80,
                    type: 'grass',
                    weakness: 'fire',
                    attacks: [{
                        name: 'Poison Sting',
                        damage: 20,
                        energyRequirements: [{ type: 'grass', amount: 1 }],
                        effects: [ applyStatus('poison') ],
                    }],
                }),
            },
        });

        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'poison-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('poison-creature-0', { grass: 1 }),
            ),
        });

        const effects = statusEffectsOf(state, 1);
        expect(effects).to.have.length(1);
        expect(effects[0].type).to.equal('poison');
    });

    it('should apply different conditions (burn)', () => {
        const testRepository = new MockCardRepository({
            creatures: {
                'burn-creature': testCreature('burn-creature', {
                    maxHp: 90,
                    type: 'fire',
                    weakness: 'water',
                    attacks: [{
                        name: 'Flame Burst',
                        damage: 30,
                        energyRequirements: [{ type: 'fire', amount: 1 }],
                        effects: [ applyStatus('burn') ],
                    }],
                }),
            },
        });

        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'burn-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('burn-creature-0', { fire: 1 }),
                StateBuilder.withMockedCoinFlips([ false ]),
            ),
        });

        const effects = statusEffectsOf(state, 1);
        expect(effects).to.have.length(1);
        expect(effects[0].type).to.equal('burn');
    });

    it('should target different creature (self-active)', () => {
        const testRepository = new MockCardRepository({
            creatures: {
                'self-status-creature': testCreature('self-status-creature', {
                    maxHp: 100,
                    type: 'psychic',
                    weakness: 'darkness',
                    attacks: [{
                        name: 'Self Confuse',
                        damage: 50,
                        energyRequirements: [{ type: 'psychic', amount: 1 }],
                        effects: [ applyStatus('confusion', 'self') ],
                    }],
                }),
            },
        });

        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'self-status-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('self-status-creature-0', { psychic: 1 }),
            ),
        });

        const effects = statusEffectsOf(state, 0);
        expect(effects).to.have.length(1);
        expect(effects[0].type).to.equal('confusion');
    });

    it('should replace conflicting status effects', () => {
        const testRepository = new MockCardRepository({
            creatures: {
                'multi-status-creature': testCreature('multi-status-creature', {
                    maxHp: 100,
                    type: 'psychic',
                    weakness: 'darkness',
                    attacks: [{
                        name: 'Status Overload',
                        damage: 0,
                        energyRequirements: [{ type: 'psychic', amount: 1 }],
                        effects: [ applyStatus('sleep'), applyStatus('confusion') ],
                    }],
                }),
            },
        });

        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'multi-status-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withEnergy('multi-status-creature-0', { psychic: 1 }),
                StateBuilder.withStatusEffect(1, 'paralysis'),
            ),
        });

        const effects = statusEffectsOf(state, 1);
        expect(effects).to.have.length(1);
        expect(effects[0].type).to.equal('confusion', 'Should keep last applied status');
    });

    it('should allow compatible status effects (poison + burn)', () => {
        const testRepository = new MockCardRepository({
            creatures: {
                'toxic-creature': testCreature('toxic-creature', {
                    maxHp: 110,
                    type: 'grass',
                    weakness: 'fire',
                    retreatCost: 2,
                    attacks: [{
                        name: 'Toxic Burn',
                        damage: 40,
                        energyRequirements: [{ type: 'grass', amount: 2 }],
                        effects: [ applyStatus('poison'), applyStatus('burn') ],
                    }],
                }),
            },
        });

        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'toxic-creature'),
                // Survives the attack and the checkup's poison and burn damage
                StateBuilder.withCreatures(1, 'high-hp-creature'),
                StateBuilder.withEnergy('toxic-creature-0', { grass: 2 }),
                StateBuilder.withMockedCoinFlips([ false ]),
            ),
        });

        const effects = statusEffectsOf(state, 1);
        expect(effects).to.have.length(2);
        
        const statusTypes = effects.map(e => e.type);
        expect(statusTypes).to.include('poison');
        expect(statusTypes).to.include('burn');
    });

    it.skip('should deal between-turn damage (poison = 10, burn = 20)', () => {
        // TODO: Implement using mergeActionIntoState helper for better test isolation
    });
});

describe('Status recovery during the checkup between turns', () => {
    const opposingActives = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature'),
        StateBuilder.withEnergy('basic-creature-1', { fire: 1 }),
    );

    it('lets a sleeping card wake up after the opponent\'s turn', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage(), new AttackResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                opposingActives,
                StateBuilder.withStatusEffect(1, 'sleep'),
                StateBuilder.withMockedCoinFlips([ true ]),
            ),
        });

        expect(damageOn(state, 0)).to.equal(20, 'the woken card should have attacked');
    });

    it('lets a burned card recover after the opponent\'s turn', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage(), new EndTurnResponseMessage() ],
            stateCustomizer: StateBuilder.combine(
                opposingActives,
                StateBuilder.withStatusEffect(1, 'burn'),
                StateBuilder.withMockedCoinFlips([ true ]),
            ),
        });

        expect(damageOn(state, 1)).to.equal(20, 'burn damage should only apply at the first checkup');
    });

    it('keeps a card paralyzed through its owner\'s turn', () => {
        const { state } = runTestGame({
            actions: [ new EndTurnResponseMessage(), expectRejected(new AttackResponseMessage(0), 'Asleep or paralyzed cannot attack') ],
            stateCustomizer: StateBuilder.combine(
                opposingActives,
                StateBuilder.withStatusEffect(1, 'paralysis'),
            ),
        });

        expect(damageOn(state, 0)).to.equal(0, 'the paralyzed card should not have attacked');
    });
});

describe('Status conditions when a card leaves the active spot', () => {
    const testRepository = new MockCardRepository({
        items: {
            'switch-item': {
                templateId: 'switch-item',
                name: 'Switch Item',
                effects: [{
                    type: 'switch',
                    target: { type: 'fixed', player: 'opponent', position: 'active' },
                    switchWith: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
                }],
            },
            'bounce-item': {
                templateId: 'bounce-item',
                name: 'Bounce Item',
                effects: [{
                    type: 'remove-field-card',
                    target: { type: 'fixed', player: 'opponent', position: 'active' },
                    destination: 'hand',
                }],
            },
            'pull-evolution-item': {
                templateId: 'pull-evolution-item',
                name: 'Pull Evolution Item',
                effects: [{
                    type: 'pull-evolution',
                    target: { type: 'fixed', player: 'self', position: 'active' },
                }],
            },
        },
    });

    const poisonedOpponent = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'basic-creature'),
        StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
        StateBuilder.withStatusEffect(1, 'poison'),
    );

    it('does not pass conditions to the replacement after a knockout', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
            stateCustomizer: StateBuilder.combine(
                poisonedOpponent,
                StateBuilder.withDamage('basic-creature-1', 40),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature');
        expect(damageOn(state, 1)).to.equal(0, 'the replacement should not take poison damage');
    });

    it('does not pass conditions to the card switched in by an effect', () => {
        const { state } = runTestGame({
            actions: [
                new PlayCardResponseMessage('switch-item', 'item'),
                new EndTurnResponseMessage(),
            ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                poisonedOpponent,
                StateBuilder.withHand(0, [ itemCard('switch-item') ]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature');
        expect(damageOn(state, 1)).to.equal(0, 'the switched in card should not take poison damage');
    });

    it('does not pass conditions to the replacement after an effect removes the active card', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('bounce-item', 'item'), new SelectActiveCardResponseMessage(0), new EndTurnResponseMessage() ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                poisonedOpponent,
                StateBuilder.withHand(0, [ itemCard('bounce-item') ]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature');
        expect(damageOn(state, 1)).to.equal(0, 'the replacement should not take poison damage');
    });

    it('removes conditions when an effect evolves the active card', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('pull-evolution-item', 'item'), new EndTurnResponseMessage() ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withStatusEffect(0, 'poison'),
                StateBuilder.withHand(0, [ itemCard('pull-evolution-item') ]),
                StateBuilder.withDeck(0, [{ templateId: 'evolution-creature', type: 'creature' }]),
            ),
        });

        expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('evolution-creature');
        expect(damageOn(state, 0)).to.equal(0, 'the evolved card should not take poison damage');
    });
});
