import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { EvolveResponseMessage } from '../src/messages/response/evolve-response-message.js';
import { PlayCardResponseMessage } from '../src/messages/response/play-card-response-message.js';
import { RetreatResponseMessage } from '../src/messages/response/retreat-response-message.js';
import { SelectActiveCardResponseMessage } from '../src/messages/response/select-active-card-response-message.js';
import { CreatureAttack } from '../src/repository/card-types.js';
import { EffectValue } from '../src/repository/effect-value-types.js';
import { StateBuilder } from './helpers/state-builder.js';
import { runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';

describe('Moved from the Bench to the Active Spot this turn', () => {
    const BASE_DAMAGE = 20;
    const BONUS_DAMAGE = 60;

    const movedDamage: EffectValue = {
        type: 'conditional',
        condition: { movedToActiveThisTurn: true },
        trueValue: { type: 'constant', value: BONUS_DAMAGE },
        falseValue: { type: 'constant', value: BASE_DAMAGE },
    };

    // "During this turn, if this Pokemon moved from your Bench to the Active Spot, your opponent's Active is now Paralyzed"
    const movedParalysis: CreatureAttack = {
        name: 'Zip-Zap Surfing',
        damage: 0,
        energyRequirements: [{ type: 'fire', amount: 1 }],
        effects: [{
            type: 'conditional-delegation',
            condition: {
                type: 'conditional',
                condition: { movedToActiveThisTurn: true },
                trueValue: { type: 'constant', value: 1 },
                falseValue: { type: 'constant', value: 0 },
            },
            trueEffects: [{ type: 'status', condition: 'paralysis', target: { type: 'fixed', player: 'opponent', position: 'active' }}],
            falseEffects: [],
        }],
    };

    const repository = new MockCardRepository({
        creatures: {
            'surprise-striker': {
                templateId: 'surprise-striker',
                name: 'Surprise Striker',
                maxHp: 100,
                type: 'colorless',
                weakness: 'grass',
                retreatCost: 0,
                attacks: [{ name: 'Surprise Strike', damage: movedDamage, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
            'surprise-striker-evolved': {
                templateId: 'surprise-striker-evolved',
                name: 'Surprise Striker Evolved',
                maxHp: 150,
                type: 'colorless',
                weakness: 'grass',
                retreatCost: 0,
                previousStageName: 'Surprise Striker',
                attacks: [{ name: 'Surprise Strike', damage: movedDamage, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
            'paralyzing-striker': {
                templateId: 'paralyzing-striker',
                name: 'Paralyzing Striker',
                maxHp: 100,
                type: 'colorless',
                weakness: 'grass',
                retreatCost: 0,
                attacks: [ movedParalysis ],
            },
            'plain-active': {
                templateId: 'plain-active',
                name: 'Plain Active',
                maxHp: 100,
                type: 'colorless',
                weakness: 'grass',
                retreatCost: 0,
                attacks: [{ name: 'Plain Attack', damage: 10, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
            'tank-defender': {
                templateId: 'tank-defender',
                name: 'Tank Defender',
                maxHp: 300,
                type: 'colorless',
                weakness: 'grass',
                retreatCost: 0,
                attacks: [{ name: 'Plain Attack', damage: 10, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
        },
        supporters: {
            recall: {
                templateId: 'recall',
                name: 'Recall',
                effects: [{ type: 'remove-field-card', target: { type: 'fixed', player: 'self', position: 'active' }, destination: 'hand' }],
            },
            'self-switch': {
                templateId: 'self-switch',
                name: 'Self Switch',
                effects: [{
                    type: 'switch',
                    target: { type: 'fixed', player: 'self', position: 'active' },
                    switchWith: { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field', position: 'bench' }},
                }],
            },
            'drag-out': {
                templateId: 'drag-out',
                name: 'Drag Out',
                effects: [{
                    type: 'switch',
                    target: { type: 'fixed', player: 'opponent', position: 'active' },
                    switchWith: { type: 'single-choice', chooser: 'self', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
                }],
            },
        },
    });

    const withStrikerOnBench = (striker: string) => StateBuilder.combine(
        StateBuilder.withCreatures(0, 'plain-active', [ striker ]),
        StateBuilder.withCreatures(1, 'tank-defender'),
        StateBuilder.withEnergy(`${striker}-0-0`, { fire: 1 }),
    );

    const defenderDamage = (state: ReturnType<typeof runTestGame>['state']) => state.field.creatures[1][0].damageTaken;

    it('does not apply to a creature that started the turn in the Active Spot', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'surprise-striker'),
                StateBuilder.withCreatures(1, 'tank-defender'),
                StateBuilder.withEnergy('surprise-striker-0', { fire: 1 }),
            ),
        });

        expect(defenderDamage(state)).to.equal(BASE_DAMAGE);
    });

    it('applies to a creature that retreated into the Active Spot', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: withStrikerOnBench('surprise-striker'),
        });

        expect(defenderDamage(state)).to.equal(BONUS_DAMAGE);
    });

    it('applies to a creature switched in by an effect', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('self-switch', 'supporter'), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                withStrikerOnBench('surprise-striker'),
                StateBuilder.withHand(0, [{ templateId: 'self-switch', type: 'supporter' }]),
            ),
        });

        expect(defenderDamage(state)).to.equal(BONUS_DAMAGE);
    });

    it('applies to a creature promoted after its Active left the field', () => {
        const { state: removed } = runTestGame({
            actions: [ new PlayCardResponseMessage('recall', 'supporter') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                withStrikerOnBench('surprise-striker'),
                StateBuilder.withHand(0, [{ templateId: 'recall', type: 'supporter' }]),
            ),
        });
        const { state } = runTestGame({
            actions: [ new SelectActiveCardResponseMessage(0), new AttackResponseMessage(0) ],
            resumeFrom: removed,
            customRepository: repository,
        });

        expect(defenderDamage(state)).to.equal(BONUS_DAMAGE);
    });

    it('applies to an opponent creature pulled into the Active Spot', () => {
        const { state } = runTestGame({
            actions: [ new PlayCardResponseMessage('drag-out', 'supporter') ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'plain-active'),
                StateBuilder.withCreatures(1, 'tank-defender', [ 'surprise-striker' ]),
                StateBuilder.withHand(0, [{ templateId: 'drag-out', type: 'supporter' }]),
            ),
        });

        expect(state.field.creatures[1][0].fieldInstanceId).to.equal('surprise-striker-1-0');
        expect(state.field.creatures[1][0].movedToActiveThisTurn).to.equal(true, 'the pulled creature moved to the Active Spot');
        expect(state.field.creatures[1][1].movedToActiveThisTurn).to.equal(false, 'the creature sent to the Bench did not');
    });

    it('does not apply to the creature that retreated to the Bench', () => {
        const { state } = runTestGame({
            actions: [ new RetreatResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: withStrikerOnBench('surprise-striker'),
        });

        expect(state.field.creatures[0][1].fieldInstanceId).to.equal('plain-active-0');
        expect(state.field.creatures[0][1].movedToActiveThisTurn).to.equal(false);
    });

    it('is kept when the creature evolves after moving', () => {
        const { state } = runTestGame({
            actions: [
                new RetreatResponseMessage(0),
                new EvolveResponseMessage('surprise-striker-evolved', 0),
                new AttackResponseMessage(0),
            ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                withStrikerOnBench('surprise-striker'),
                StateBuilder.withHand(0, [{ templateId: 'surprise-striker-evolved', type: 'creature' }]),
            ),
        });

        expect(defenderDamage(state)).to.equal(BONUS_DAMAGE);
    });

    it('expires when the next turn starts', () => {
        const { state: ended } = runTestGame({
            actions: [ new RetreatResponseMessage(0), new EndTurnResponseMessage() ],
            customRepository: repository,
            stateCustomizer: withStrikerOnBench('surprise-striker'),
        });
        const { state: backToPlayer } = runTestGame({
            actions: [ new EndTurnResponseMessage() ],
            resumeFrom: ended,
            customRepository: repository,
            playerPosition: 1,
        });
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            resumeFrom: backToPlayer,
            customRepository: repository,
        });

        expect(backToPlayer.field.creatures[0][0].movedToActiveThisTurn).to.equal(false);
        expect(defenderDamage(state)).to.equal(BASE_DAMAGE);
    });

    it('conditions a status effect on having moved', () => {
        const moved = runTestGame({
            actions: [ new RetreatResponseMessage(0), new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: withStrikerOnBench('paralyzing-striker'),
        }).state;
        const stayed = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'paralyzing-striker'),
                StateBuilder.withCreatures(1, 'tank-defender'),
                StateBuilder.withEnergy('paralyzing-striker-0', { fire: 1 }),
            ),
        }).state;

        expect(moved.statusEffects.activeStatusEffects[1].map(effect => effect.type)).to.include('paralysis');
        expect(stayed.statusEffects.activeStatusEffects[1].map(effect => effect.type)).to.not.include('paralysis');
    });
});
