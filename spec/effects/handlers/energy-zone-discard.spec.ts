import { expect } from 'chai';
import { AttachEnergyResponseMessage } from '../../../src/messages/response/attach-energy-response-message.js';
import { EndTurnResponseMessage } from '../../../src/messages/response/end-turn-response-message.js';
import { UseStadiumResponseMessage } from '../../../src/messages/response/use-stadium-response-message.js';
import { ActionValidator } from '../../../src/effects/action-validator.js';
import { StadiumData } from '../../../src/repository/card-types.js';
import { StateBuilder } from '../../helpers/state-builder.js';
import { HandlerDataBuilder } from '../../helpers/handler-data-builder.js';
import { testCreature } from '../../helpers/card-fixtures.js';
import { expectRejected, runTestGame } from '../../helpers/test-helpers.js';
import { MockCardRepository } from '../../mock-repository.js';

describe('Energy Zone Discard Effect', () => {
    // "Once during each player's turn, that player may discard the Energy that has been generated in their Energy Zone. If they do, the next Energy is produced."
    const rainbowCave: StadiumData = {
        templateId: 'rainbow-cave',
        name: 'Rainbow Cave',
        trigger: { type: 'manual', unlimited: false },
        effects: [{ type: 'energy-zone-discard' }],
    };
    const repository = new MockCardRepository({
        creatures: { attacker: testCreature('attacker') },
        stadiums: { 'rainbow-cave': rainbowCave },
    });

    // The first turn of the game is player 0's, so the zones of both players are set for the turns that follow
    const setup = StateBuilder.combine(
        StateBuilder.withCreatures(0, 'attacker'),
        StateBuilder.withCreatures(1, 'attacker'),
        StateBuilder.withStadium('rainbow-cave'),
        StateBuilder.withCurrentEnergy(0, 'fire'),
        StateBuilder.withNextEnergy(0, 'water'),
        StateBuilder.withNextEnergy(1, 'grass'),
    );
    const play = (...actions: Parameters<typeof runTestGame>[0]['actions']) => runTestGame({ actions: [ ...actions ], customRepository: repository, stateCustomizer: setup });

    it('discards the generated Energy and produces the next one', () => {
        const { state } = play(new UseStadiumResponseMessage());

        expect(state.energy.currentEnergy[0]).to.equal('water', 'The previewed Energy should be produced');
        expect(state.energy.nextEnergy[0]).to.not.equal(null, 'A new Energy should be previewed');
    });

    it('does not attach the discarded Energy to a creature or discard it as a card', () => {
        const { state } = play(new UseStadiumResponseMessage());

        expect(state.energy.attachedEnergyByInstance['attacker-0'] ?? {}).to.not.have.property('fire');
        expect(state.energy.discardedEnergy[0].fire).to.equal(0);
    });

    it('lets the produced Energy be attached', () => {
        const { state } = play(new UseStadiumResponseMessage(), new AttachEnergyResponseMessage(0));

        expect(state.energy.attachedEnergyByInstance['attacker-0'].water).to.equal(1);
        expect(state.energy.currentEnergy[0]).to.equal(null);
    });

    it('can be used once during a turn', () => {
        const { state } = play(new UseStadiumResponseMessage(), expectRejected(new UseStadiumResponseMessage(), 'Cannot use stadium - already used this turn'));

        expect(state.energy.currentEnergy[0]).to.equal('water', 'The second use should not have produced another Energy');
    });

    it('can be used by each player in their own turn, whoever played the stadium', () => {
        const { state: afterFirstPlayer } = play(new UseStadiumResponseMessage(), new EndTurnResponseMessage());
        // Resuming continues on the very state, so what is checked of the turn before is read first
        const generatedForSecondPlayer = afterFirstPlayer.energy.currentEnergy[1];
        const { state } = runTestGame({
            actions: [ new UseStadiumResponseMessage(), expectRejected(new UseStadiumResponseMessage(), 'Cannot use stadium - already used this turn') ],
            customRepository: repository,
            resumeFrom: afterFirstPlayer,
            playerPosition: 1,
        });

        expect(generatedForSecondPlayer).to.equal('grass', 'The second player should be generated the Energy previewed for them');
        expect(state.energy.currentEnergy[1]).to.not.equal(null);
        expect(state.energy.nextEnergy[1]).to.not.equal(null);
        expect(state.energy.currentEnergy[0]).to.equal('water', 'The Energy Zone of the first player should not have been touched');
    });

    describe('when there is no Energy generated', () => {
        const canUse = (currentEnergy: 'fire' | null) => ActionValidator.canUseStadium(
            HandlerDataBuilder.default(
                HandlerDataBuilder.withStadium('rainbow-cave', 0, 'Rainbow Cave'),
                HandlerDataBuilder.withEnergyState([ currentEnergy, null ]),
            ),
            repository, 0,
        );

        it('cannot be used once the Energy has been attached', () => {
            expect(canUse('fire')).to.equal(true);
            expect(canUse(null)).to.equal(false);
        });

        it('leaves the Energy Zone as it is', () => {
            const { state } = runTestGame({
                actions: [ new UseStadiumResponseMessage() ],
                customRepository: repository,
                stateCustomizer: StateBuilder.combine(setup, StateBuilder.withCurrentEnergy(0, null)),
            });

            expect(state.energy.currentEnergy[0]).to.equal(null);
            expect(state.energy.nextEnergy[0]).to.equal('water');
        });
    });
});
