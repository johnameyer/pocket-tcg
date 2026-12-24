import { ActionValidator } from '../effects/action-validator.js';
import { PassiveEffectMatcher } from '../effects/passive-effect-matcher.js';
import { EnergyController, AttachableEnergyType } from '../controllers/energy-controller.js';
import { HandlerData } from '../game-handler.js';
import { CardRepository } from '../repository/card-repository.js';
import { CreatureAttack } from '../repository/card-types.js';
import { EffectValue } from '../repository/effect-value-types.js';
import { HpEffect } from '../repository/effect-types.js';
import { getCurrentTemplateId, getFieldInstanceId } from '../utils/field-card-utils.js';

/** A rough size for a value, only used to rank attacks against each other */
function estimateValue(value: EffectValue): number {
    switch (value.type) {
        case 'constant':
            return value.value;
        case 'addition':
            return value.values.reduce((sum: number, part: EffectValue) => sum + estimateValue(part), 0);
        case 'multiplication':
            return estimateValue(value.base) * estimateValue(value.multiplier);
        case 'coin-flip': {
            const flipCount = value.flipCount ?? 1;
            return (typeof flipCount === 'number' ? flipCount : estimateValue(flipCount)) * (value.headsValue + value.tailsValue) / 2;
        }
        case 'flip-until-tails':
            // A fair coin averages one heads before the first tails
            return value.headsValue;
        case 'conditional':
        case 'comparison':
            return (estimateValue(value.trueValue) + estimateValue(value.falseValue)) / 2;
        case 'count':
        case 'stadium-in-play':
        case 'moved-count':
        case 'player-context-resolved':
        case 'hand-shortfall':
            return 1;
    }
}

function isOwnSide(effect: HpEffect<'defender' | 'attacker'>): boolean {
    const target = effect.target;
    if (target.type === 'contextual') {
        return target.reference === 'attacker';
    }
    if (target.type === 'fixed') {
        return target.player === 'self';
    }
    return target.type !== 'resolved' && target.criteria.player === 'self';
}

/** The damage an attack is expected to deal to the opponent, including damage done through effects */
function attackDamage(attack: CreatureAttack): number {
    const printed = typeof attack.damage === 'number' ? attack.damage : estimateValue(attack.damage);
    return (attack.effects ?? []).reduce((sum, effect) => effect.type === 'hp' && effect.operation === 'damage' && !isOwnSide(effect)
        ? sum + estimateValue(effect.amount)
        : sum, printed);
}

/**
 * Decides where the default bot puts its energy, when it retreats, and what it attacks with.
 * Whether a move is allowed is always left to the shared ActionValidator.
 */
export class DefaultBotStrategy {
    constructor(
        private readonly handlerData: HandlerData,
        private readonly cardRepository: CardRepository,
        private readonly playerId: number,
    ) {}

    private get positions(): number[] {
        return this.handlerData.field.creatures[this.playerId].map((creature, position) => position);
    }

    private creatureData(position: number) {
        return this.cardRepository.getCreature(getCurrentTemplateId(this.handlerData.field.creatures[this.playerId][position]));
    }

    private shortfall(position: number, attack: CreatureAttack, extraEnergy: AttachableEnergyType[]): number {
        const instanceId = getFieldInstanceId(this.handlerData.field.creatures[this.playerId][position]);
        const attached = { ...EnergyController.getAttachedEnergyByInstance(this.handlerData.energy, instanceId) };
        extraEnergy.forEach(type => attached[type]++);
        const requirements = PassiveEffectMatcher.getModifiedAttackEnergyRequirements(this.handlerData, this.cardRepository, this.playerId, position, attack.energyRequirements);
        return EnergyController.getEnergyShortfall(attached, requirements);
    }

    /** The strongest attack this creature, or an evolution of it in hand, could ever pay for with this deck's energy */
    private goalAttack(position: number): CreatureAttack[] {
        const creature = this.creatureData(position);
        const evolutions = this.handlerData.hand.hand
            .filter(card => card.type === 'creature')
            .map(card => this.cardRepository.getCreature(card.templateId))
            .filter(data => data.previousStageName === creature.name);
        const deckTypes: string[] = this.handlerData.energy.availableTypes[this.playerId];
        return [ creature, ...evolutions ]
            .flatMap(data => data.attacks)
            .filter(attack => attack.energyRequirements.every(({ type }) => type === 'colorless' || deckTypes.includes(type)))
            .sort((a, b) => attackDamage(b) - attackDamage(a))
            .slice(0, 1);
    }

    /** The most damage the creature at this position can pay for right now */
    private readyDamage(position: number): number {
        return Math.max(0, ...this.creatureData(position).attacks
            .filter(attack => this.shortfall(position, attack, []) === 0)
            .map(attackDamage));
    }

    private remainingHp(position: number): number {
        return this.creatureData(position).maxHp - this.handlerData.field.creatures[this.playerId][position].damageTaken;
    }

    /** The most damage the active creature is allowed to deal this turn */
    private activeDamage(): number {
        return Math.max(0, ...this.creatureData(0).attacks
            .filter((attack, index) => ActionValidator.canUseAttack(this.handlerData, this.cardRepository, this.playerId, index))
            .map(attackDamage));
    }

    /** Bench positions that could deal damage straight away, best first */
    private readyBench(): number[] {
        return this.positions.slice(1)
            .filter(position => this.readyDamage(position) > 0)
            .sort((a, b) => this.readyDamage(b) - this.readyDamage(a) || this.remainingHp(b) - this.remainingHp(a));
    }

    /**
     * The active creature is powered until it can pay for its best attack, then the bench.
     * @returns The field position to attach to, or -1 if energy can't be attached
     */
    chooseEnergyPosition(): number {
        const open = this.positions.filter(position => ActionValidator.canAttachEnergyTo(this.handlerData, this.cardRepository, this.playerId, position));
        if (open.length === 0) {
            return -1;
        }
        const energy = EnergyController.getAvailableEnergyTypes(this.handlerData.energy, this.playerId);
        const wanted = open.flatMap(position => this.goalAttack(position)
            .filter(attack => this.shortfall(position, attack, energy) < this.shortfall(position, attack, []))
            .map(attack => ({ position, damage: attackDamage(attack), missing: this.shortfall(position, attack, []) })));
        const attackers = wanted.filter(target => target.damage > 0)
            // The active creature first, then whichever benched creature is closest to attacking
            .sort((a, b) => Number(b.position === 0) - Number(a.position === 0) || a.missing - b.missing || b.damage - a.damage);

        const activeIsOneShort = attackers.some(target => target.position === 0 && target.missing === 1);
        const enablesRetreat = open.includes(0)
            && this.activeDamage() === 0
            && this.readyBench().length > 0
            && ActionValidator.getRetreatEnergyShortfall(this.handlerData, this.cardRepository, this.playerId) > 0;
        if (enablesRetreat && !activeIsOneShort) {
            return 0;
        }

        return [ ...attackers, ...wanted ].map(target => target.position)[0] ?? open[0];
    }

    /**
     * Retreats when the active creature can't deal damage, or when leaving costs nothing and the bench hits harder.
     * @returns The bench position to retreat to, or -1 to stay
     */
    chooseRetreatPosition(): number {
        const replacement = this.readyBench()[0] ?? -1;
        if (replacement === -1 || !ActionValidator.canRetreat(this.handlerData, this.cardRepository, this.playerId)) {
            return -1;
        }
        const activeDamage = this.activeDamage();
        const isFreeUpgrade = ActionValidator.getRetreatCost(this.handlerData, this.cardRepository, this.playerId) === 0
            && this.readyDamage(replacement) > activeDamage;
        return activeDamage === 0 || isFreeUpgrade ? replacement : -1;
    }

    /** @returns The index of the most damaging usable attack, or -1 if none can be used */
    chooseAttack(): number {
        if (!this.handlerData.field.creatures[this.playerId][0]) {
            return -1;
        }
        const attacks = this.creatureData(0).attacks;
        return attacks
            .map((attack, index) => index)
            .filter(index => ActionValidator.canUseAttack(this.handlerData, this.cardRepository, this.playerId, index))
            .sort((a, b) => attackDamage(attacks[b]) - attackDamage(attacks[a]))[0] ?? -1;
    }

    /** The benched position to send out after a knockout: able to attack, else closest to it, else healthiest */
    choosePromotionPosition(): number {
        const missing = (position: number) => Math.min(Infinity, ...this.goalAttack(position)
            .filter(attack => attackDamage(attack) > 0)
            .map(attack => this.shortfall(position, attack, [])));
        return this.positions.slice(1).sort((a, b) => this.readyDamage(b) - this.readyDamage(a)
            || Number(missing(a) > missing(b)) - Number(missing(a) < missing(b))
            || this.remainingHp(b) - this.remainingHp(a))[0];
    }
}
