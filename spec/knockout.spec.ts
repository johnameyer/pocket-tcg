import { expect } from 'chai';
import { AttackResponseMessage } from '../src/messages/response/attack-response-message.js';
import { SelectActiveCardResponseMessage } from '../src/messages/response/select-active-card-response-message.js';
import { getCurrentTemplateId } from '../src/utils/field-card-utils.js';
import { GameCard } from '../src/controllers/card-types.js';
import { EndTurnResponseMessage } from '../src/messages/response/end-turn-response-message.js';
import { StateBuilder } from './helpers/state-builder.js';
import { runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';
import { creatureCard } from './helpers/card-fixtures.js';

describe('Knockout System', () => {
    describe('Point Awarding', () => {
        it('should award points when creature is knocked out', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature'),
                    StateBuilder.withDamage('high-hp-creature-1', 160), // 180 HP - 160 damage = 20 HP, attack does 20 damage = KO
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                    (state) => {
                        state.points = [ 0, 0 ]; 
                    },
                ),
            });
            
            expect(state.points[0]).to.be.greaterThan(0, 'Player 0 should have gained points for knocking out creature');
        });

        it('should award 1 point when a regular card is knocked out', () => {
            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0),
                    new SelectActiveCardResponseMessage(0),
                ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withDamage('basic-creature-1', 40), // Pre-damage so 20 damage attack will KO (40 + 20 = 60 HP)
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(state.points[0]).to.equal(1, 'Player 0 should have 1 point from basic knockout');
        });

        it('should award 2 points when an ex card is knocked out', () => {
            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0),
                    new SelectActiveCardResponseMessage(0),
                ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'ex-creature', [ 'basic-creature' ]),
                    StateBuilder.withDamage('ex-creature-1', 100), // Pre-damage so 20 damage attack will KO (100 + 20 = 120 HP)
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(state.points[0]).to.equal(2, 'Player 0 should have 2 points from ex knockout');
        });

        it('should award 3 points when a mega ex card is knocked out', () => {
            const { state } = runTestGame({
                actions: [
                    new AttackResponseMessage(0), // Knockout ends the game, so no replacement is selected
                ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'mega-ex-creature', [ 'basic-creature' ]),
                    StateBuilder.withDamage('mega-ex-creature-1', 100), // Pre-damage so 20 damage attack will KO (100 + 20 = 120 HP)
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(state.points[0]).to.equal(3, 'Player 0 should have 3 points from mega ex knockout');
        });
    });

    it('should handle bench promotion after knockout', () => {
        const { state } = runTestGame({
            actions: [
                new AttackResponseMessage(0),
                new SelectActiveCardResponseMessage(0),
            ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'evolution-creature', [ 'high-hp-creature' ]),
                StateBuilder.withDamage('evolution-creature-1', 180), // Close to KO
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });
        
        expect(getCurrentTemplateId(state.field.creatures[1][0])).to.equal('high-hp-creature', 'Bench creature should be promoted to active after knockout');
    });

    it('should discard knocked out active creature', () => {
        const { state } = runTestGame({
            actions: [
                new AttackResponseMessage(0),
                new SelectActiveCardResponseMessage(0),
            ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'evolution-creature', [ 'high-hp-creature' ]),
                StateBuilder.withDamage('evolution-creature-1', 180), // Close to KO
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
            ),
        });
        
        // Player 1's active creature should be knocked out and in discard pile
        expect(state.discard[1].length).to.be.greaterThan(0, 'Player 1 should have cards in discard pile');
        expect(state.discard[1].some((card: GameCard) => card.templateId === 'evolution-creature')).to.be.true;
        
        // Card conservation: knocked out card is in discard, not lost
        expect(state.discard[1].some((card: GameCard) => card.templateId === 'evolution-creature')).to.be.true;
    });

    it('should discard all cards in evolution stack when evolved creature is knocked out', () => {
        const { state } = runTestGame({
            actions: [
                new AttackResponseMessage(0),
                new SelectActiveCardResponseMessage(0),
            ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                // Start with basic creature, evolve it, then damage it near KO
                StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
                StateBuilder.withHand(1, [ creatureCard('evolution-creature') ]),
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withCanEvolve(1, 0),
                (state) => {
                    // Manually create an evolved creature for testing
                    const player1ActiveCard = state.field.creatures[1][0];
                    if (player1ActiveCard) {
                        // Add evolution form to the stack
                        player1ActiveCard.evolutionStack.push({
                            instanceId: 'evolution-creature-evolved',
                            templateId: 'evolution-creature',
                        });
                        // Damage the evolved creature near KO (evolution-creature has 180 HP)
                        player1ActiveCard.damageTaken = 160;
                    }
                },
            ),
        });
        
        // Both the base form and evolved form should be in the discard pile
        const discardPile = state.discard[1];
        expect(discardPile.length).to.be.greaterThanOrEqual(2, 'Both forms should be in discard pile');
        expect(discardPile.some(card => card.templateId === 'basic-creature')).to.be.true;
        expect(discardPile.some(card => card.templateId === 'evolution-creature')).to.be.true;
        
        // Card conservation: both evolution stack cards moved to discard
        expect(discardPile.filter(card => card.templateId === 'basic-creature').length).to.be.greaterThan(0, 'Base form in discard');
        expect(discardPile.filter(card => card.templateId === 'evolution-creature').length).to.be.greaterThan(0, 'Evolved form in discard');
    });

    it('should detach tools when creature with tool is knocked out', () => {
        const { state } = runTestGame({
            actions: [
                new AttackResponseMessage(0),
                new SelectActiveCardResponseMessage(0),
            ],
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withCreatures(1, 'evolution-creature', [ 'high-hp-creature' ]),
                StateBuilder.withDamage('evolution-creature-1', 180), // Close to KO
                StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                StateBuilder.withTool('evolution-creature-1', 'basic-tool'),
            ),
        });
        
        // Tool should be detached after knockout
        expect(state.tools.attachedTools['evolution-creature-1']).to.be.undefined;
        
        // Creature should be in discard pile
        expect(state.discard[1].length).to.be.greaterThan(0, 'Player 1 should have cards in discard pile');
    });

    it('should detach tools when benched creature with tool is knocked out', () => {
        const { state } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: new MockCardRepository({
                creatures: {
                    'bench-sniper': {
                        templateId: 'bench-sniper',
                        name: 'Bench Sniper',
                        maxHp: 60,
                        type: 'fire',
                        weakness: 'water',
                        retreatCost: 1,
                        attacks: [{
                            name: 'Snipe',
                            damage: 0,
                            energyRequirements: [{ type: 'fire', amount: 1 }],
                            effects: [{
                                type: 'hp',
                                amount: { type: 'constant', value: 20 },
                                target: { type: 'all-matching', criteria: { player: 'opponent', location: 'field', position: 'bench' }},
                                operation: 'damage',
                            }],
                        }],
                    },
                },
            }),
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'bench-sniper'),
                StateBuilder.withCreatures(1, 'basic-creature', [ 'basic-creature' ]),
                StateBuilder.withDamage('basic-creature-1-0', 40), // Bench creature near KO
                StateBuilder.withEnergy('bench-sniper-0', { fire: 1 }),
                StateBuilder.withTool('basic-creature-1-0', 'basic-tool'),
            ),
        });

        expect(state.field.creatures[1]).to.have.length(1, 'Benched creature should be knocked out');
        expect(state.tools.attachedTools['basic-creature-1-0']).to.be.undefined;
    });

    // basic-creature has 60 HP; hp-boost-stadium raises it to 80
    describe('HP bonuses and knockouts', () => {
        it('knocks out a boosted active card once damage reaches its boosted HP', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(0) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature' ]),
                    StateBuilder.withStadium('hp-boost-stadium'),
                    StateBuilder.withDamage('basic-creature-1', 60),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                ),
            });

            expect(state.points[0]).to.equal(1);
        });

        it('keeps a boosted benched card in play while damage is below its boosted HP', () => {
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature' ]),
                    StateBuilder.withStadium('hp-boost-stadium'),
                    StateBuilder.withDamage('basic-creature-0-0', 60),
                ),
            });

            expect(state.field.creatures[0]).to.have.length(2);
            expect(state.points[1]).to.equal(0);
        });

        it('removes exactly the knocked out cards when several benched cards go down together', () => {
            const { state } = runTestGame({
                actions: [ new EndTurnResponseMessage() ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature', 'high-hp-creature' ]),
                    StateBuilder.withDamage('basic-creature-0-0', 60),
                    StateBuilder.withDamage('basic-creature-0-1', 60),
                ),
            });

            expect(state.field.creatures[0].map(card => card.fieldInstanceId)).to.deep.equal([ 'basic-creature-0', 'high-hp-creature-0-2' ]);
            expect(state.points[1]).to.equal(2);
        });

        it('promotes the chosen card and keeps the rest of the bench after an active knockout', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0), new SelectActiveCardResponseMessage(1) ],
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'basic-creature', [ 'high-hp-creature', 'tank-creature' ]),
                    StateBuilder.withDamage('basic-creature-1', 40),
                    StateBuilder.withEnergy('basic-creature-0', { fire: 1 }),
                    StateBuilder.withEnergy('basic-creature-1', { fire: 1 }),
                ),
            });

            expect(state.field.creatures[1].map(card => card.fieldInstanceId)).to.deep.equal([ 'tank-creature-1-1', 'high-hp-creature-1-0' ]);
            expect(state.discard[1].map(card => card.templateId)).to.deep.equal([ 'basic-creature' ]);
            expect(state.energy.attachedEnergyByInstance['basic-creature-1']?.fire ?? 0).to.equal(0);
            expect(state.points[0]).to.equal(1);
        });
    });
});
