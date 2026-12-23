import { expect } from 'chai';
import { expectRejected, runTestGame } from '../helpers/test-helpers.js';
import { StateBuilder } from '../helpers/state-builder.js';
import { MockCardRepository } from '../mock-repository.js';
import { AttackResponseMessage, PlayCardResponseMessage, SelectCardResponseMessage, SelectTargetResponseMessage } from '../../src/messages/response/index.js';
import { EffectValue } from '../../src/repository/effect-value-types.js';
import { EvolutionSkipEffect } from '../../src/repository/effect-types.js';
import { getCurrentTemplateId } from '../../src/utils/field-card-utils.js';

/** One per heads over `flipCount` flips */
const headsCount = (flipCount: number): EffectValue => ({ type: 'coin-flip', headsValue: 1, tailsValue: 0, flipCount });
/** The number of the source player's benched creatures */
const ownBenchCount: EffectValue = { type: 'count', countType: 'field', criteria: { player: 'self', location: 'field', position: 'bench' }};
/** The number of metal energy on the source player's active creature */
const activeMetalCount: EffectValue = { type: 'count', countType: 'energy', fieldCriteria: { player: 'self', position: 'active' }, energyCriteria: { energyTypes: [ 'metal' ] }};

const card = (templateId: string, type: 'creature' | 'item' | 'supporter' = 'creature') => ({ templateId, type });

describe('Effect value counts', () => {
    describe('multi-choice field target count', () => {
        const damageChosen = (templateId: string, count: number | EffectValue) => ({
            templateId,
            name: templateId,
            effects: [{
                type: 'hp' as const,
                operation: 'damage' as const,
                amount: { type: 'constant' as const, value: 20 },
                target: { type: 'multi-choice' as const, chooser: 'self' as const, criteria: { player: 'opponent' as const, location: 'field' as const }, count },
            }],
        });
        const repository = new MockCardRepository({
            supporters: {
                'fixed-count-damage': damageChosen('fixed-count-damage', 2),
                'bench-count-damage': damageChosen('bench-count-damage', ownBenchCount),
                'heads-count-damage': damageChosen('heads-count-damage', headsCount(3)),
                'single-heads-damage': damageChosen('single-heads-damage', headsCount(1)),
            },
        });
        const opponentField = StateBuilder.withCreatures(1, 'high-hp-creature', [ 'high-hp-creature', 'high-hp-creature', 'high-hp-creature' ]);

        it('still prompts for a fixed number of targets', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('fixed-count-damage', 'supporter'),
                    new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 0 }, { playerId: 1, fieldIndex: 2 }]),
                ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    opponentField,
                    StateBuilder.withHand(0, [ card('fixed-count-damage', 'supporter') ]),
                ),
            });

            expect(state.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 20, 0, 20, 0 ]);
        });

        it('prompts for as many targets as the field count evaluates to', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-count-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    opponentField,
                    StateBuilder.withHand(0, [ card('bench-count-damage', 'supporter') ]),
                ),
            });

            expect(state.turnState.pendingSelection?.count).to.equal(2, 'Two own benched creatures should mean two targets');

            const { state: resolved } = runTestGame({
                actions: [ new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 1 }, { playerId: 1, fieldIndex: 3 }]) ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(resolved.turnState.pendingSelection).to.be.undefined;
            expect(resolved.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 0, 20, 0, 20 ]);
        });

        it('replaces a selection of a different size than the evaluated count with the first two targets', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-count-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature', [ 'basic-creature', 'basic-creature' ]),
                    opponentField,
                    StateBuilder.withHand(0, [ card('bench-count-damage', 'supporter') ]),
                ),
            });

            const { state: rejected } = runTestGame({
                actions: [ expectRejected(new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 0 }, { playerId: 1, fieldIndex: 1 }, { playerId: 1, fieldIndex: 2 }]), 'Invalid target selection') ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(rejected.turnState.pendingSelection).to.be.undefined;
            expect(rejected.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 20, 20, 0, 0 ]);
        });

        it('flips once, prompting for and accepting the number of heads', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-count-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    opponentField,
                    StateBuilder.withHand(0, [ card('heads-count-damage', 'supporter') ]),
                    // Only the first three flips belong to the effect; flipping again would see three more heads
                    StateBuilder.withMockedCoinFlips([ true, false, true, true, true, true ]),
                ),
            });

            expect(state.turnState.pendingSelection?.count).to.equal(2, 'Two heads should mean two targets');

            const { state: resolved } = runTestGame({
                actions: [ new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 0 }, { playerId: 1, fieldIndex: 1 }]) ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(resolved.turnState.pendingSelection).to.be.undefined;
            expect(resolved.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 20, 20, 0, 0 ]);
            expect(resolved.coinFlip.mockedResults.length).to.equal(3, 'Only the three flips for the count should have been used');
        });

        it('replaces a selection of a different size than the number of heads with the first two targets', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-count-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    opponentField,
                    StateBuilder.withHand(0, [ card('heads-count-damage', 'supporter') ]),
                    StateBuilder.withMockedCoinFlips([ true, false, true, true, true, true ]),
                ),
            });

            const { state: rejected } = runTestGame({
                actions: [ expectRejected(new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 0 }, { playerId: 1, fieldIndex: 1 }, { playerId: 1, fieldIndex: 2 }]), 'Invalid target selection') ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(rejected.turnState.pendingSelection).to.be.undefined;
            expect(rejected.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 20, 20, 0, 0 ]);
            expect(rejected.coinFlip.mockedResults.length).to.equal(3, 'Only the three flips for the count should have been used');
        });

        it('flips once when the number of heads matches every available target', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-count-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    StateBuilder.withCreatures(1, 'high-hp-creature', [ 'high-hp-creature', 'high-hp-creature' ]),
                    StateBuilder.withHand(0, [ card('heads-count-damage', 'supporter') ]),
                    // Flipping again would see no heads and choose nothing
                    StateBuilder.withMockedCoinFlips([ true, true, true, false, false, false ]),
                ),
            });

            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 20, 20, 20 ]);
            expect(state.coinFlip.mockedResults.length).to.equal(3);
        });

        it('uses a guaranteed heads for the count', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('single-heads-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    opponentField,
                    StateBuilder.withHand(0, [ card('single-heads-damage', 'supporter') ]),
                    initial => {
                        initial.coinFlip.nextFlipGuaranteedHeads = true;
                    },
                ),
            });

            expect(state.turnState.pendingSelection?.count).to.equal(1, 'The guaranteed heads should mean one target');
            expect(state.coinFlip.nextFlipGuaranteedHeads).to.be.false;

            const { state: resolved } = runTestGame({
                actions: [ new SelectTargetResponseMessage([{ playerId: 1, fieldIndex: 3 }]) ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(resolved.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 0, 0, 0, 20 ]);
        });

        it('does nothing without prompting when the count is 0', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-count-damage', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    StateBuilder.withCreatures(0, 'basic-creature'),
                    opponentField,
                    StateBuilder.withHand(0, [ card('bench-count-damage', 'supporter') ]),
                ),
            });

            expect(getExecutedCount()).to.equal(1, 'The supporter should still be played');
            expect(state.hand[0].length).to.equal(0, 'The supporter should have left the hand');
            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(state.field.creatures[1].every(creature => creature.damageTaken === 0)).to.be.true;
        });
    });

    describe('random field target count', () => {
        const randomHits = (count: number | EffectValue) => [{
            type: 'hp' as const,
            operation: 'damage' as const,
            amount: { type: 'constant' as const, value: 40 },
            target: { type: 'all-matching' as const, random: true as const, count, criteria: { player: 'opponent' as const, location: 'field' as const }},
        }];
        const repository = new MockCardRepository({
            creatures: {
                'metal-scatterer': {
                    templateId: 'metal-scatterer',
                    name: 'Metal Scatterer',
                    maxHp: 120,
                    type: 'metal',
                    retreatCost: 1,
                    attacks: [
                        { name: 'Fixed Scatter', damage: 0, energyRequirements: [], effects: randomHits(2) },
                        { name: 'Metal Scatter', damage: 0, energyRequirements: [], effects: randomHits(activeMetalCount) },
                        { name: 'Coin Scatter', damage: 0, energyRequirements: [], effects: randomHits(headsCount(2)) },
                        {
                            name: 'Scatter Then Strike',
                            damage: 0,
                            energyRequirements: [],
                            effects: [
                                ...randomHits(activeMetalCount),
                                { type: 'hp', operation: 'damage', amount: { type: 'constant', value: 10 }, target: { type: 'fixed', player: 'opponent', position: 'active' }},
                            ],
                        },
                    ],
                },
            },
        });
        const fieldWith = (metal: number) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'metal-scatterer'),
            StateBuilder.withCreatures(1, 'high-hp-creature', [ 'high-hp-creature', 'high-hp-creature' ]),
            StateBuilder.withEnergy('metal-scatterer-0', { metal }),
        );

        it('still picks a fixed number of times', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(0) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith(0), StateBuilder.withMockedRandomSelections([ 1, 1 ])),
            });

            expect(state.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 0, 80, 0 ]);
        });

        it('picks once for each metal energy on the attacker', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(1) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith(3), StateBuilder.withMockedRandomSelections([ 0, 2, 2 ])),
            });

            expect(state.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 40, 0, 80 ]);
        });

        it('picks once for each heads', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(2) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(
                    fieldWith(0),
                    StateBuilder.withMockedCoinFlips([ true, false ]),
                    StateBuilder.withMockedRandomSelections([ 1, 2 ]),
                ),
            });

            expect(state.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 0, 40, 0 ]);
        });

        it('skips the hits without stopping the rest of the attack when there is no metal energy', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(3) ],
                customRepository: repository,
                stateCustomizer: fieldWith(0),
            });

            expect(state.field.creatures[1].map(creature => creature.damageTaken)).to.deep.equal([ 10, 0, 0 ]);
        });
    });

    describe('energy discard count', () => {
        const discardFromDefender = (count: number | EffectValue) => [{
            type: 'energy-discard' as const,
            energySource: { type: 'field' as const, fieldTarget: { type: 'fixed' as const, player: 'opponent' as const, position: 'active' as const }, count, random: true },
        }];
        const repository = new MockCardRepository({
            creatures: {
                'energy-breaker': {
                    templateId: 'energy-breaker',
                    name: 'Energy Breaker',
                    maxHp: 120,
                    type: 'metal',
                    retreatCost: 1,
                    attacks: [
                        { name: 'Fixed Break', damage: 0, energyRequirements: [], effects: discardFromDefender(1) },
                        { name: 'Team Break', damage: 0, energyRequirements: [], effects: discardFromDefender(ownBenchCount) },
                        { name: 'Coin Break', damage: 0, energyRequirements: [], effects: discardFromDefender(headsCount(3)) },
                    ],
                },
            },
        });
        const fieldWith = (bench: string[]) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'energy-breaker', bench),
            StateBuilder.withCreatures(1, 'high-hp-creature'),
            StateBuilder.withEnergy('high-hp-creature-1', { fire: 4 }),
        );

        it('still discards a fixed number of energy', () => {
            const { state } = runTestGame({ actions: [ new AttackResponseMessage(0) ], customRepository: repository, stateCustomizer: fieldWith([]) });

            expect(state.energy.attachedEnergyByInstance['high-hp-creature-1'].fire).to.equal(3);
        });

        it('discards one energy for each own benched creature', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(1) ],
                customRepository: repository,
                stateCustomizer: fieldWith([ 'basic-creature', 'basic-creature' ]),
            });

            expect(state.energy.attachedEnergyByInstance['high-hp-creature-1'].fire).to.equal(2);
            expect(state.energy.discardedEnergy[1].fire).to.equal(2);
        });

        it('discards one energy for each heads', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(2) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith([]), StateBuilder.withMockedCoinFlips([ true, true, true ])),
            });

            expect(state.energy.attachedEnergyByInstance['high-hp-creature-1'].fire).to.equal(1);
        });

        it('discards nothing when the count is 0', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(1) ],
                customRepository: repository,
                stateCustomizer: fieldWith([]),
            });

            expect(state.energy.attachedEnergyByInstance['high-hp-creature-1'].fire).to.equal(4);
            expect(state.energy.discardedEnergy[1].fire).to.equal(0);
        });
    });

    describe('energy transfer count', () => {
        const transferFromDiscard = (templateId: string, count: number | EffectValue) => ({
            templateId,
            name: templateId,
            effects: [{
                type: 'energy-transfer' as const,
                source: { type: 'discard' as const, count },
                target: { type: 'fixed' as const, player: 'self' as const, position: 'active' as const },
            }],
        });
        const repository = new MockCardRepository({
            supporters: {
                'fixed-recycle': transferFromDiscard('fixed-recycle', 1),
                'bench-recycle': transferFromDiscard('bench-recycle', ownBenchCount),
                'heads-recycle': transferFromDiscard('heads-recycle', headsCount(2)),
            },
        });
        const fieldWith = (supporter: string, bench: string[]) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature', bench),
            StateBuilder.withHand(0, [ card(supporter, 'supporter') ]),
            StateBuilder.withDiscardedEnergy(0, { fire: 3 }),
        );

        it('still moves a fixed number of energy', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('fixed-recycle', 'supporter') ],
                customRepository: repository,
                stateCustomizer: fieldWith('fixed-recycle', []),
            });

            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].fire).to.equal(1);
        });

        it('moves one energy for each own benched creature', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-recycle', 'supporter') ],
                customRepository: repository,
                stateCustomizer: fieldWith('bench-recycle', [ 'basic-creature', 'basic-creature' ]),
            });

            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].fire).to.equal(2);
            expect(state.energy.discardedEnergy[0].fire).to.equal(1);
        });

        it('moves one energy for each heads', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-recycle', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith('heads-recycle', []), StateBuilder.withMockedCoinFlips([ false, true ])),
            });

            expect(state.energy.attachedEnergyByInstance['basic-creature-0'].fire).to.equal(1);
            expect(state.energy.discardedEnergy[0].fire).to.equal(2);
        });

        it('moves nothing when no heads are flipped', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-recycle', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith('heads-recycle', []), StateBuilder.withMockedCoinFlips([ false, false ])),
            });

            expect(getExecutedCount()).to.equal(1);
            expect(state.energy.attachedEnergyByInstance['basic-creature-0']?.fire ?? 0).to.equal(0);
            expect(state.energy.discardedEnergy[0].fire).to.equal(3);
        });
    });

    describe('multi-choice card target count', () => {
        const fieldBase: EvolutionSkipEffect['fieldBase'] = { type: 'single-choice', chooser: 'self', criteria: { player: 'self', location: 'field' }};
        const skipItem = (templateId: string, count: number | EffectValue) => ({
            templateId,
            name: templateId,
            effects: [{
                type: 'evolution-skip' as const,
                fieldBase,
                handEvolution: { type: 'multi-choice' as const, chooser: 'self' as const, player: 'self' as const, location: 'hand' as const, criteria: { cardType: 'creature' as const }, count },
            }],
        });
        const repository = new MockCardRepository({
            items: {
                'fixed-skip': skipItem('fixed-skip', 1),
                'bench-skip': skipItem('bench-skip', ownBenchCount),
                'heads-skip': skipItem('heads-skip', headsCount(1)),
            },
        });
        const fieldWith = (item: string, bench: string[]) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature', bench),
            StateBuilder.withHand(0, [ card(item, 'item'), card('stage-2-creature'), card('stage-2-creature') ]),
        );

        it('still prompts for a fixed number of cards', () => {
            const { state } = runTestGame({
                actions: [
                    new PlayCardResponseMessage('fixed-skip', 'item'),
                    new SelectCardResponseMessage([ 'stage-2-creature' ]),
                ],
                customRepository: repository,
                stateCustomizer: fieldWith('fixed-skip', []),
            });

            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('stage-2-creature');
            expect(state.hand[0].length).to.equal(1);
        });

        it('chooses as many cards as the field count evaluates to', () => {
            // With one benched creature the count is 1, so there is a choice between the two copies
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-skip', 'item') ],
                customRepository: repository,
                stateCustomizer: fieldWith('bench-skip', [ 'high-hp-creature' ]),
            });

            expect(state.turnState.pendingSelection?.count).to.equal(1);

            const { state: resolved } = runTestGame({
                actions: [ new SelectCardResponseMessage([ 'stage-2-creature' ]) ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(getCurrentTemplateId(resolved.field.creatures[0][0])).to.equal('stage-2-creature');
            expect(resolved.hand[0].length).to.equal(1);
        });

        it('prompts for and accepts the number of heads', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-skip', 'item') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith('heads-skip', []), StateBuilder.withMockedCoinFlips([ true, false ])),
            });

            expect(state.turnState.pendingSelection?.count).to.equal(1);

            const { state: resolved } = runTestGame({
                actions: [ new SelectCardResponseMessage([ 'stage-2-creature' ]) ],
                customRepository: repository,
                resumeFrom: state,
            });

            expect(getCurrentTemplateId(resolved.field.creatures[0][0])).to.equal('stage-2-creature');
            expect(resolved.coinFlip.mockedResults).to.deep.equal([ false ], 'Only the flip for the count should have been used');
        });

        it('does nothing without prompting when no heads are flipped', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-skip', 'item') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith('heads-skip', []), StateBuilder.withMockedCoinFlips([ false ])),
            });

            expect(getExecutedCount()).to.equal(1);
            expect(state.turnState.pendingSelection).to.be.undefined;
            expect(getCurrentTemplateId(state.field.creatures[0][0])).to.equal('basic-creature');
            expect(state.hand[0].length).to.equal(2, 'Both stage 2 cards should stay in hand');
        });
    });

    describe('deck window n', () => {
        const peekSupporter = (templateId: string, n: number | EffectValue) => ({
            templateId,
            name: templateId,
            effects: [
                { type: 'move-cards' as const, source: { type: 'fixed' as const, player: 'self' as const, location: 'deck' as const, window: { from: 'top' as const, n }, criteria: { cardType: 'item' as const }}, destination: { location: 'hand' as const }},
                { type: 'shuffle' as const, target: 'self' as const },
            ],
        });
        const repository = new MockCardRepository({
            supporters: {
                'fixed-peek': peekSupporter('fixed-peek', 2),
                'bench-peek': peekSupporter('bench-peek', ownBenchCount),
                'heads-peek': peekSupporter('heads-peek', headsCount(3)),
            },
            items: {
                'basic-item': { templateId: 'basic-item', name: 'Basic Item', effects: [] },
            },
        });
        // The top of the deck is the end of the list: the top two cards hold one item
        const deck = StateBuilder.withDeck(0, [ card('basic-item', 'item'), card('basic-item', 'item'), card('basic-creature'), card('basic-item', 'item') ]);
        const fieldWith = (supporter: string, bench: string[]) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'basic-creature', bench),
            StateBuilder.withHand(0, [ card(supporter, 'supporter') ]),
            deck,
        );
        const itemsInHand = (hand: Array<{ templateId: string }>) => hand.filter(handCard => handCard.templateId === 'basic-item').length;

        it('still looks at a fixed number of cards', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('fixed-peek', 'supporter') ],
                customRepository: repository,
                stateCustomizer: fieldWith('fixed-peek', []),
            });

            expect(itemsInHand(state.hand[0])).to.equal(1);
        });

        it('looks at one card for each own benched creature', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('bench-peek', 'supporter') ],
                customRepository: repository,
                stateCustomizer: fieldWith('bench-peek', [ 'basic-creature', 'basic-creature', 'basic-creature' ]),
            });

            expect(itemsInHand(state.hand[0])).to.equal(2);
            expect(state.deck[0].length).to.equal(2);
        });

        it('looks at one card for each heads', () => {
            const { state } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-peek', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith('heads-peek', []), StateBuilder.withMockedCoinFlips([ true, false, true ])),
            });

            expect(itemsInHand(state.hand[0])).to.equal(1);
            expect(state.deck[0].length).to.equal(3);
        });

        it('takes nothing from the deck when no heads are flipped', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ new PlayCardResponseMessage('heads-peek', 'supporter') ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith('heads-peek', []), StateBuilder.withMockedCoinFlips([ false, false, false ])),
            });

            expect(getExecutedCount()).to.equal(1, 'A coin flip count may come out above 0, so the supporter can be played');
            expect(itemsInHand(state.hand[0])).to.equal(0);
            // The shuffle that follows the peek still happens, so only the deck's contents are unchanged
            expect(state.deck[0].map(deckCard => deckCard.templateId).sort()).to.deep.equal([ 'basic-creature', 'basic-item', 'basic-item', 'basic-item' ]);
        });

        it('cannot be played when the count is known to be 0', () => {
            const { state, getExecutedCount } = runTestGame({
                actions: [ expectRejected(new PlayCardResponseMessage('bench-peek', 'supporter'), 'Supporter effects cannot be applied') ],
                customRepository: repository,
                stateCustomizer: fieldWith('bench-peek', []),
            });

            expect(getExecutedCount()).to.equal(0);
            expect(state.hand[0].map(handCard => handCard.templateId)).to.deep.equal([ 'bench-peek' ]);
            expect(state.deck[0].length).to.equal(4);
        });
    });

    describe('pull-to-bench count', () => {
        const pull = (count: number | EffectValue) => [{ type: 'pull-to-bench' as const, source: { type: 'random' as const, player: 'self' as const, location: 'deck' as const, criteria: { cardType: 'creature' as const, names: [ 'Basic Creature' ] }, count }}];
        const repository = new MockCardRepository({
            creatures: {
                'bench-caller': {
                    templateId: 'bench-caller',
                    name: 'Bench Caller',
                    maxHp: 100,
                    type: 'metal',
                    retreatCost: 1,
                    attacks: [
                        { name: 'Fixed Call', damage: 0, energyRequirements: [], effects: pull(1) },
                        { name: 'Metal Call', damage: 0, energyRequirements: [], effects: pull(activeMetalCount) },
                        { name: 'Coin Call', damage: 0, energyRequirements: [], effects: pull(headsCount(3)) },
                    ],
                },
            },
        });
        const fieldWith = (metal: number) => StateBuilder.combine(
            StateBuilder.withCreatures(0, 'bench-caller'),
            StateBuilder.withCreatures(1, 'high-hp-creature'),
            StateBuilder.withEnergy('bench-caller-0', { metal }),
            StateBuilder.withDeck(0, [ card('basic-creature'), card('basic-creature'), card('basic-creature'), card('basic-creature') ]),
        );

        it('still places a fixed number of creatures', () => {
            const { state } = runTestGame({ actions: [ new AttackResponseMessage(0) ], customRepository: repository, stateCustomizer: fieldWith(0) });

            expect(state.field.creatures[0].length).to.equal(2);
        });

        it('places one creature for each metal energy on the attacker', () => {
            const { state } = runTestGame({ actions: [ new AttackResponseMessage(1) ], customRepository: repository, stateCustomizer: fieldWith(2) });

            expect(state.field.creatures[0].length).to.equal(3);
            expect(state.deck[0].length).to.equal(2);
        });

        it('places one creature for each heads', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(2) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith(0), StateBuilder.withMockedCoinFlips([ true, false, true ])),
            });

            expect(state.field.creatures[0].length).to.equal(3);
        });

        it('places nothing when no heads are flipped', () => {
            const { state } = runTestGame({
                actions: [ new AttackResponseMessage(2) ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(fieldWith(0), StateBuilder.withMockedCoinFlips([ false, false, false ])),
            });

            expect(state.field.creatures[0].length).to.equal(1);
            expect(state.deck[0].length).to.equal(4);
        });
    });
});
