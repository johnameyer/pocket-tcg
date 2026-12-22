import { expect } from 'chai';
import { PlayCardResponseMessage } from '../../../../src/messages/response/play-card-response-message.js';
import { AttackResponseMessage } from '../../../../src/messages/response/attack-response-message.js';
import { StateBuilder } from '../../../helpers/state-builder.js';
import { expectRejected, runTestGame } from '../../../helpers/test-helpers.js';
import { MockCardRepository } from '../../../mock-repository.js';

describe('HP Bonus Effect', () => {
    const basicCreature = { templateId: 'basic-creature', type: 'creature' as const };
    const hpTool = { templateId: 'hp-tool', type: 'tool' as const };

    const testRepository = new MockCardRepository({
        creatures: {
            'basic-creature': {
                templateId: 'basic-creature',
                name: 'Basic Creature',
                maxHp: 80,
                type: 'fire',
                weakness: 'water',
                retreatCost: 1,
                attacks: [{ name: 'Basic Attack', damage: 20, energyRequirements: [{ type: 'fire', amount: 1 }] }],
            },
            'low-hp-creature': {
                templateId: 'low-hp-creature',
                name: 'Low HP Creature',
                maxHp: 50,
                type: 'grass',
                weakness: 'fire',
                retreatCost: 1,
                attacks: [{ name: 'Weak Attack', damage: 60, energyRequirements: [{ type: 'grass', amount: 1 }] }],
            },
        },
        tools: {
            'hp-tool': {
                templateId: 'hp-tool',
                name: 'HP Tool',
                effects: [{
                    type: 'passive',
                    modifier: {
                        type: 'hp-bonus',
                        amount: { type: 'constant', value: 30 },
                        target: { player: 'self', position: 'active' },
                        duration: { type: 'while-in-play' },
                    },
                }],
            },
        },
    });

    const lowHpCreature = { templateId: 'low-hp-creature', type: 'creature' as const };

    it('should allow creature to survive attacks that would normally KO (basic operation)', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-hp-creature'),
                StateBuilder.withCreatures(1, 'basic-creature'),
                StateBuilder.withTool('basic-creature-1', 'hp-tool'), // HP bonus tool attached
                StateBuilder.withEnergy('low-hp-creature-0', { grass: 1 }),
                StateBuilder.withDamage('basic-creature-1', 40), // Pre-damage: would be KO'd at 50 HP base
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(100, 'Should have taken 100 total damage (40 + 60)');
        expect(state.field.creatures[1][0]).to.exist; // Should survive with HP bonus (50 + 30 = 80 HP)
    });

    it('should be attached via tool attachment', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('hp-tool', 'tool', 0, 0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withHand(0, [ hpTool ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have attached HP tool');
        expect(state.tools.attachedTools['basic-creature-0']).to.exist;
        expect(state.tools.attachedTools['basic-creature-0'].templateId).to.equal('hp-tool');
    });

    it('should prevent KO when creature would normally be knocked out', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-hp-creature'),
                StateBuilder.withCreatures(1, 'low-hp-creature'),
                StateBuilder.withTool('low-hp-creature-1', 'hp-tool'), // Target has HP bonus (50 + 30 = 80 HP)
                StateBuilder.withEnergy('low-hp-creature-0', { grass: 1 }),
                StateBuilder.withDamage('low-hp-creature-1', 10), // 10 + 60 = 70 damage, would KO 50 HP base but not 80 HP with bonus
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(state.field.creatures[1][0]).to.exist; // Should survive with HP bonus
        expect(state.field.creatures[1][0].damageTaken).to.equal(70, 'Should have taken 70 damage and survived with 10 HP');
    });

    it('should work with bench creature', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ new PlayCardResponseMessage('hp-tool', 'tool', 0, 1) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature', [ 'low-hp-creature' ]),
                StateBuilder.withHand(0, [ hpTool ]),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have attached HP tool to bench');
        expect(state.tools.attachedTools['low-hp-creature-0-0']).to.exist;
        expect(state.tools.attachedTools['low-hp-creature-0-0'].templateId).to.equal('hp-tool');
    });

    it('should not apply HP bonus to a different creature occupying the tool holder\'s old position', () => {
        /*
         * Tool is attached to the BENCHED creature, not the active one - simulates the real
         * traced bug (Giant Cape's holder retreats, a different creature becomes active) without
         * needing to drive a full retreat/promotion sequence through the state machine.
         *
         * Damage is capped separately (FieldController.applyDamage reads the bonus straight off
         * the tools controller by field instance id, which was never affected by this bug), so
         * this asserts on the actual knockout decision (isKnockedOut / points awarded) rather
         * than on damageTaken - 20 pre-damage + 60 attack damage lands exactly on
         * basic-creature's own 80 HP, which must knock it out; the bug would have it survive by
         * wrongly inheriting the benched tool holder's +30.
         */
        const { state, getExecutedCount } = runTestGame({
            actions: [ new AttackResponseMessage(0) ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'low-hp-creature'),
                StateBuilder.withCreatures(1, 'basic-creature', [ 'low-hp-creature' ]),
                StateBuilder.withTool('low-hp-creature-1-0', 'hp-tool'), // tool on the BENCH creature
                StateBuilder.withEnergy('low-hp-creature-0', { grass: 1 }),
                StateBuilder.withDamage('basic-creature-1', 20),
            ),
        });

        expect(getExecutedCount()).to.equal(1, 'Should have executed attack');
        expect(state.field.creatures[1][0].damageTaken).to.equal(80, 'Should have taken 80 total damage');
        expect(state.points[0]).to.equal(1, 'Player 0 should have knocked out the active creature - it must not inherit the benched tool holder\'s HP bonus');
    });

    it('should prevent tool attachment when creature already has one', () => {
        const { state, getExecutedCount } = runTestGame({
            actions: [ expectRejected(new PlayCardResponseMessage('hp-tool', 'tool', 0, 0), 'Cannot attach tool when creature already has one') ],
            customRepository: testRepository,
            stateCustomizer: StateBuilder.combine(
                StateBuilder.withCreatures(0, 'basic-creature'),
                StateBuilder.withTool('basic-creature-0', 'hp-tool'), // Already has tool
                StateBuilder.withHand(0, [ hpTool ]),
            ),
        });

        expect(getExecutedCount()).to.equal(0, 'Should not have attached second tool');
        expect(state.hand[0].length).to.equal(1, 'Tool should remain in hand');
    });
});
