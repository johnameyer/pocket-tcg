import { GlobalController, GenericControllerProvider } from '@cards-ts/core';
import { DiscardController } from './discard-controller.js';
import { CardRepositoryController } from './card-repository-controller.js';
import { EffectController } from './effect-controller.js';

export type StadiumState = {
    activeStadium?: {
        templateId: string;
        instanceId: string;
        owner: number; // Player who played the stadium
        name: string;
    };
};

type StadiumDependencies = {
    discard: DiscardController;
    cardRepository: CardRepositoryController;
    effects: EffectController;
};

export class StadiumControllerProvider implements GenericControllerProvider<StadiumState, StadiumDependencies, StadiumController> {
    controller(state: StadiumState, controllers: StadiumDependencies): StadiumController {
        return new StadiumController(state, controllers);
    }
    
    initialState(): StadiumState {
        return {
            activeStadium: undefined,
        };
    }
    
    dependencies() {
        return { discard: true, cardRepository: true, effects: true } as const;
    }
}

export class StadiumController extends GlobalController<StadiumState, StadiumDependencies> {
    validate() {
        if (this.state.activeStadium) {
            try {
                this.controllers.cardRepository.getStadium(this.state.activeStadium.templateId);
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                throw new Error(`Invalid stadium templateId "${this.state.activeStadium.templateId}": ${errorMessage}`);
            }
        }
        return true;
    }

    /**
     * Play a stadium card to the field. If there's an existing stadium, it will be discarded.
     * 
     * @param templateId - The template ID of the stadium card being played
     * @param instanceId - The instance ID of the specific stadium card copy
     * @param owner - The player index (0 or 1) who is playing the stadium
     * @param name - The display name of the stadium for tracking and UI purposes
     */
    public playStadium(templateId: string, instanceId: string, owner: number, name: string): void {
        // Discard the existing stadium if there is one
        this.discardStadium();
        
        // Set the new stadium
        this.state.activeStadium = {
            templateId,
            instanceId,
            owner,
            name,
        };
    }

    /**
     * Get the currently active stadium, if any.
     */
    public getActiveStadium(): { templateId: string; instanceId: string; owner: number; name: string } | undefined {
        return this.state.activeStadium;
    }

    /**
     * Discard the active stadium, if any, to the discard pile of the player who played it
     * and remove the passive effects it registered while in play.
     */
    public discardStadium(): void {
        if (this.state.activeStadium) {
            this.controllers.effects.clearEffectsForInstance(this.state.activeStadium.instanceId);
            this.controllers.discard.discardCard(this.state.activeStadium.owner, {
                instanceId: this.state.activeStadium.instanceId,
                templateId: this.state.activeStadium.templateId,
                type: 'stadium',
            });
            this.state.activeStadium = undefined;
        }
    }
}
