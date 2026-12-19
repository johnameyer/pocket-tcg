import { ChoiceOption, ChoiceTarget, ResolvedChoiceTarget } from '../../repository/targets/choice-target.js';
import { HandlerData } from '../../game-handler.js';
import { Controllers } from '../../controllers/controllers.js';
import { EffectContext } from '../effect-context.js';

/**
 * Result of resolving a `ChoiceTarget` through the generic ResolutionRequirement pipeline.
 */
export type ChoiceTargetResolutionResult =
    | ResolvedChoiceTarget
    | { type: 'requires-selection', availableChoices: Array<{ name: string; value: string }> }
    | { type: 'no-valid-targets' };

/**
 * A per-choice predicate, e.g. to only offer choices whose behavior can currently apply.
 * See the `dependsOn`/`filter` TODO on `ResolutionRequirement` for the scope of this mechanism.
 */
export type ChoiceCandidateFilter = (candidate: ChoiceOption, resolved: Record<string, unknown>, controllers: Controllers, context: EffectContext) => boolean;

/**
 * Resolves the `ChoiceTarget` family (`single-choice` / `resolved`) used by effects that
 * plug named-choice selection into the generic ResolutionRequirement pipeline (e.g.
 * choice-delegation).
 */
export class ChoiceTargetResolver {
    static resolveTarget(
        target: ChoiceTarget | undefined,
        controllers: Controllers,
        context: EffectContext,
        filter?: ChoiceCandidateFilter,
        resolved: Record<string, unknown> = {},
    ): ChoiceTargetResolutionResult {
        if (!target) {
            return { type: 'no-valid-targets' };
        }

        if (target.type === 'resolved') {
            return target;
        }

        const choices = filter
            ? target.choices.filter(choice => filter(choice, resolved, controllers, context))
            : target.choices;

        if (choices.length === 0) {
            return { type: 'no-valid-targets' };
        }

        if (choices.length === 1) {
            return { type: 'resolved', value: choices[0].value };
        }

        return { type: 'requires-selection', availableChoices: choices };
    }

    /**
     * Checks whether a choice target has any choices available. Used for the coarse
     * availability pre-check in `EffectApplier.canApplyEffect`.
     */
    static isTargetAvailable(target: ChoiceTarget | undefined, _handlerData: HandlerData): boolean {
        if (!target) {
            return false;
        }
        if (target.type === 'resolved') {
            return true;
        }
        return target.choices.length > 0;
    }
}
