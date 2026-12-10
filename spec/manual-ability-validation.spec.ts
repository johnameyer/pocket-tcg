import { expect } from 'chai';
import { ActionValidator } from '../src/effects/action-validator.js';
import { UseAbilityResponseMessage } from '../src/messages/response/use-ability-response-message.js';
import { CreatureData } from '../src/repository/card-types.js';
import { getCurrentInstanceId } from '../src/utils/field-card-utils.js';
import { HandlerDataBuilder } from './helpers/handler-data-builder.js';
import { StateBuilder } from './helpers/state-builder.js';
import { runTestGame } from './helpers/test-helpers.js';
import { MockCardRepository } from './mock-repository.js';

const attacks = [{ name: 'Tap', damage: 10, energyRequirements: [] }];
const ping = [{ type: 'hp' as const, operation: 'damage' as const, amount: { type: 'constant' as const, value: 20 }, target: { type: 'fixed' as const, player: 'opponent' as const, position: 'active' as const }}];
const creature = (templateId: string, ability: CreatureData['ability']): CreatureData => ({ templateId, name: templateId, maxHp: 100, type: 'fire', retreatCost: 1, attacks, ability });

const repository = new MockCardRepository({
    creatures: {
        'on-play-ability': creature('on-play-ability', { name: 'Arrive', trigger: { type: 'on-play' }, effects: ping }),
        'once-ability': creature('once-ability', { name: 'Ping', trigger: { type: 'manual', unlimited: false }, effects: ping }),
    },
});

const canUse = (active: string, used: boolean) => {
    const handlerData = HandlerDataBuilder.default(
        HandlerDataBuilder.withCreatures(0, active),
        HandlerDataBuilder.withCreatures(1, 'basic-creature'),
    );
    const { ability } = repository.getCreature(active);
    if (used) {
        handlerData.turnState.usedAbilitiesThisTurn.push(`${getCurrentInstanceId(handlerData.field.creatures[0][0])}-${ability!.name}`);
    }
    return ActionValidator.canUseAbility(handlerData, repository, 0, 0);
};

describe('Manual ability validation', () => {
    it('does not apply a triggered ability when asked to use it', () => {
        const { state } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.withCreatures(0, 'on-play-ability'),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(0);
    });

    it('does not offer a triggered ability', () => {
        expect(canUse('on-play-ability', false)).to.be.false;
    });

    it('offers a once per turn ability only until it has been used', () => {
        expect(canUse('once-ability', false)).to.be.true;
        expect(canUse('once-ability', true)).to.be.false;
    });

    it('applies a once per turn ability only once', () => {
        const { state } = runTestGame({
            actions: [ new UseAbilityResponseMessage(0), new UseAbilityResponseMessage(0) ],
            customRepository: repository,
            stateCustomizer: StateBuilder.withCreatures(0, 'once-ability'),
        });

        expect(state.field.creatures[1][0].damageTaken).to.equal(20);
    });
});
