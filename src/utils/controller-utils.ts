import { Controllers } from '../controllers/controllers.js';
import { HandlerData } from '../game-handler.js';

type ControllerWithGetFor = {
    getFor(position: number): unknown;
};

function hasGetFor(controller: unknown): controller is ControllerWithGetFor {
    return typeof controller === 'object' 
           && controller !== null 
           && 'getFor' in controller 
           && typeof (controller as ControllerWithGetFor).getFor === 'function';
}

/**
 * Utility functions for working with Controllers and HandlerData
 */
export class ControllerUtils {
    /**
     * Converts Controllers to HandlerData for a given player position.
     * This is similar to the asHandlerData method in GenericGameState from the core library.
     * 
     * @param controllers The controllers to convert
     * @param position The player position
     * @returns HandlerData view of the controllers
     */
    static createPlayerView(controllers: Controllers, position: number): HandlerData {
        // Check if controllers is already HandlerData
        if (this.isHandlerData(controllers)) {
            return controllers as HandlerData;
        }

        /*
         * getFor() itself is cheap (GlobalController.getFor() just returns
         * `this.state`, no cloning) - call it eagerly for every controller so
         * every key's raw data reflects the exact same instant, matching the
         * old eager implementation's atomicity. Only structuredClone() - the
         * actually expensive part, and the dominant remaining CPU cost during
         * ISMCTS tree search - is deferred to first read of that key, and
         * cached on `target` so repeat reads are free.
         *
         * This laziness must stay per-clone, not per-getFor(): controllers
         * hold mutable state that the game engine updates in place as effects
         * apply, and a single createPlayerView() result can be read from
         * multiple call sites across one synchronous decision. Deferring
         * getFor() itself (as an earlier version of this code did) let two
         * keys on the same view reflect different points in time if state
         * mutated between reads - e.g. `energy` reflecting a post-knockout
         * update while `field` still reflected the pre-knockout snapshot -
         * producing states FieldController.validate() correctly rejected as
         * inconsistent (energy attached to a field instance that no longer
         * existed). Capturing raw state up front closes that gap.
         */
        const raw = {} as Record<string, unknown>;
        for (const [ key, value ] of Object.entries(controllers)) {
            raw[key] = value === null || value === undefined
                ? value
                : (hasGetFor(value) ? value.getFor(position) : value);
        }
        const target = {} as Record<string, unknown>;
        const materialize = (prop: string): void => {
            if (prop in target || !(prop in controllers)) {
                return;
            }
            const value = raw[prop];
            target[prop] = value === undefined ? undefined : structuredClone(value);
        };
        return new Proxy(target, {
            get(_target, prop: string) {
                materialize(prop);
                return target[prop];
            },
            has(_target, prop: string) {
                return prop in target || prop in controllers;
            },
            ownKeys(_target) {
                return [ ...new Set([ ...Reflect.ownKeys(target), ...Reflect.ownKeys(controllers) ]) ];
            },
            getOwnPropertyDescriptor(_target, prop: string) {
                materialize(prop);
                return Reflect.getOwnPropertyDescriptor(target, prop);
            },
        }) as HandlerData;
    }
    
    /**
     * Determines if an object is HandlerData or Controllers.
     * 
     * @param obj The object to check
     * @returns True if the object is HandlerData, false if it's Controllers
     */
    static isHandlerData(obj: HandlerData | Controllers): obj is HandlerData {
        const hasExpectedProps = 'creature' in obj && 'turn' in obj;
        const hasControllerMethods = 'fieldCard' in obj 
                                    && typeof (obj as Record<string, unknown>).fieldCard === 'object'
                                    && (obj as Record<string, unknown>).fieldCard !== null
                                    && 'getPlayedCards' in ((obj as Record<string, unknown>).fieldCard as Record<string, unknown>);
        
        return hasExpectedProps && !hasControllerMethods;
    }
}
