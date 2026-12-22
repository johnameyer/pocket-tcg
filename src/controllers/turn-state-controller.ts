import { AbstractController, GenericControllerProvider } from '@cards-ts/core';
import { PendingSelection } from '../effects/pending-selection-types.js';

/** Damage an attack has dealt to a creature that is yet to land: all of it lands together once the attack's effects have resolved */
export type PendingAttackDamage = {
    playerId: number;
    /** Identifies the damaged creature wherever the attack's effects later move it */
    instanceId: string;
    /** The creature's field position when the damage was dealt, which is where its position-based passives are judged */
    fieldIndex: number;
    attackerFieldIndex: number;
    amount: number;
};

export type TurnStateData = {
    shouldEndTurn: boolean;
    supporterPlayedThisTurn: boolean;
    stadiumPlayedThisTurn: boolean;
    retreatedThisTurn: boolean;
    evolvedInstancesThisTurn: string[]; // Track evolved creatures by instance ID
    usedAbilitiesThisTurn: string[]; // Track ability usage by "instanceId-abilityName"
    /** Whether an attack is gathering the damage it deals; empty and closed outside of an attack */
    attackDamageOpen: boolean;
    attackDamage: PendingAttackDamage[];
    pendingSelection?: PendingSelection;
};

type TurnStateDependencies = {};

export class TurnStateControllerProvider implements GenericControllerProvider<TurnStateData, TurnStateDependencies, TurnStateController> {
    controller(state: TurnStateData, controllers: TurnStateDependencies): TurnStateController {
        return new TurnStateController(state, controllers);
    }
    
    initialState(): TurnStateData {
        return {
            shouldEndTurn: false,
            supporterPlayedThisTurn: false,
            stadiumPlayedThisTurn: false,
            retreatedThisTurn: false,
            evolvedInstancesThisTurn: [],
            usedAbilitiesThisTurn: [],
            attackDamageOpen: false,
            attackDamage: [],
            pendingSelection: undefined,
        };
    }
    
    dependencies() {
        return {} as const;
    }
}

export class TurnStateController extends AbstractController<TurnStateData, TurnStateDependencies> {
    validate() {
        return true;
    }

    /**
     * Only the chooser sees the cards on offer in a card selection: they may come from a hidden zone,
     * such as a hand or the top of a deck.
     */
    getFor(position: number): TurnStateData {
        const selection = this.state.pendingSelection;
        if (!selection || selection.selectionType !== 'card' || selection.playerId === position) {
            return this.state;
        }
        return { ...this.state, pendingSelection: { ...selection, availableCards: [] }};
    }

    public setShouldEndTurn(value: boolean): void {
        this.state.shouldEndTurn = value;
    }

    public getShouldEndTurn(): boolean {
        return this.state.shouldEndTurn;
    }

    public setSupporterPlayedThisTurn(value: boolean): void {
        this.state.supporterPlayedThisTurn = value;
    }

    public hasSupporterBeenPlayedThisTurn(): boolean {
        return this.state.supporterPlayedThisTurn;
    }

    public setStadiumPlayedThisTurn(value: boolean): void {
        this.state.stadiumPlayedThisTurn = value;
    }

    public hasStadiumBeenPlayedThisTurn(): boolean {
        return this.state.stadiumPlayedThisTurn;
    }

    public startTurn(): void {
        this.state.shouldEndTurn = false;
        this.state.supporterPlayedThisTurn = false;
        this.state.stadiumPlayedThisTurn = false;
        this.state.retreatedThisTurn = false;
        this.state.evolvedInstancesThisTurn = [];
        this.state.usedAbilitiesThisTurn = [];
    }
    
    public markEvolvedThisTurn(instanceId: string): void {
        if (!this.state.evolvedInstancesThisTurn.includes(instanceId)) {
            this.state.evolvedInstancesThisTurn.push(instanceId);
        }
    }
    
    public hasEvolvedThisTurn(instanceId: string): boolean {
        return this.state.evolvedInstancesThisTurn.includes(instanceId);
    }
    
    public markAbilityUsed(instanceId: string, abilityName: string): void {
        const abilityKey = `${instanceId}-${abilityName}`;
        if (!this.state.usedAbilitiesThisTurn) {
            this.state.usedAbilitiesThisTurn = [];
        }
        if (!this.state.usedAbilitiesThisTurn.includes(abilityKey)) {
            this.state.usedAbilitiesThisTurn.push(abilityKey);
        }
    }
    
    public hasAbilityBeenUsedThisTurn(instanceId: string, abilityName: string): boolean {
        const abilityKey = `${instanceId}-${abilityName}`;
        return this.state.usedAbilitiesThisTurn?.includes(abilityKey) || false;
    }

    public openAttackDamage(): void {
        this.state.attackDamageOpen = true;
    }

    public isAttackDamageOpen(): boolean {
        return this.state.attackDamageOpen;
    }

    public addAttackDamage(damage: PendingAttackDamage): void {
        this.state.attackDamage.push(damage);
    }

    /** Closes the attack's damage gathering and hands over what it gathered */
    public closeAttackDamage(): PendingAttackDamage[] {
        const damage = this.state.attackDamage;
        this.state.attackDamage = [];
        this.state.attackDamageOpen = false;
        return damage;
    }

    public setRetreatedThisTurn(value: boolean): void {
        this.state.retreatedThisTurn = value;
    }
    
    public hasRetreatedThisTurn(): boolean {
        return this.state.retreatedThisTurn;
    }

    public setPendingSelection(selection: PendingSelection | undefined): void {
        this.state.pendingSelection = selection;
    }
    
    public getPendingSelection(): PendingSelection | undefined {
        return this.state.pendingSelection;
    }
    
    public clearPendingSelection(): void {
        this.state.pendingSelection = undefined;
    }
}
