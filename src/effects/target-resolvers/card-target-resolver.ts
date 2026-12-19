import { CardTarget, CardLocation, CardZone, ResolvedCardTarget, SingleChoiceCardTarget, MultiChoiceCardTarget } from '../../repository/targets/card-target.js';
import { getRelativePlayer } from '../chooser-utils.js';
import { Controllers } from '../../controllers/controllers.js';
import { EffectContext } from '../effect-context.js';
import { GameCard } from '../../controllers/card-types.js';
import { HandlerData } from '../../game-handler.js';
import { CardRepository } from '../../repository/card-repository.js';
import { CardCriteriaFilter } from '../filters/card-criteria-filter.js';
import { dependsOnEarlierEffects, getCountFromView, resolveCount } from '../effect-utils.js';

/**
 * A choice card target as put to the player, with a multi-choice's bounds evaluated to the fewest and most cards
 * that may be chosen.
 */
export type PromptedCardTarget =
    | SingleChoiceCardTarget
    | (MultiChoiceCardTarget & { min: number; max: number });

/**
 * Result of resolving a `CardTarget` through the generic ResolutionRequirement pipeline.
 */
export type CardTargetResolutionResult =
    | ResolvedCardTarget
    | { type: 'requires-selection', availableCards: GameCard[], target: PromptedCardTarget }
    | { type: 'no-valid-targets' };

/**
 * A per-candidate predicate applied after location/criteria filtering, given the
 * ResolutionRequirements already resolved earlier in the same handler's requirement list.
 * See the `dependsOn`/`filter` TODO on `ResolutionRequirement` for the scope of this mechanism.
 */
export type CardCandidateFilter = (candidate: GameCard, resolved: Record<string, unknown>, controllers: Controllers, context: EffectContext) => boolean;

/** A candidate card together with the player whose zone it is in */
type CardCandidate = { card: GameCard; playerId: number };

type UnresolvedCardTarget = Exclude<CardTarget, ResolvedCardTarget>;

/**
 * Resolves the `CardTarget` family (`fixed` / `single-choice` / `multi-choice` / `random` / `resolved`).
 *
 * Serves two call sites:
 *  - The generic `ResolutionRequirement` pipeline (`effect-applier.ts`'s `resolveFrom`), used
 *    by effects like evolution-skip and move-cards, via `resolveTarget()` - which returns
 *    `ResolvedCardTarget`s ready to sit on the effect object.
 *  - SearchEffect's own bespoke ad-hoc resolution (it decides for itself how many cards to
 *    take rather than pausing on a `PendingCardSelection`), via `getAvailableCards()` - which
 *    returns the actual matching `GameCard`s directly.
 */
export class CardTargetResolver {
    /**
     * Resolves a card target, optionally narrowing candidates with a `filter` that can see
     * previously-resolved requirement values via `resolved`.
     */
    static resolveTarget(
        target: CardTarget | undefined,
        controllers: Controllers,
        context: EffectContext,
        filter?: CardCandidateFilter,
        resolved: Record<string, unknown> = {},
    ): CardTargetResolutionResult {
        if (!target) {
            return { type: 'no-valid-targets' };
        }

        if (target.type === 'resolved') {
            return target;
        }

        let candidates = this.getCandidates(target, controllers, context);

        if (filter) {
            candidates = candidates.filter(candidate => filter(candidate.card, resolved, controllers, context));
        }

        const toResolved = (chosen: CardCandidate[]): ResolvedCardTarget => ({
            type: 'resolved',
            location: target.location,
            cards: chosen.map(({ card, playerId }) => ({ instanceId: card.instanceId, playerId })),
        });

        if (candidates.length === 0) {
            // A fixed or random target that finds nothing still resolves, so its effect can record that it acted on nothing
            return target.type === 'fixed' || target.type === 'random' ? toResolved([]) : { type: 'no-valid-targets' };
        }

        if (target.type === 'fixed') {
            return toResolved(candidates);
        }

        if (target.type === 'random') {
            const count = resolveCount(target.count, controllers, context);
            const remaining = [ ...candidates ];
            const picked: CardCandidate[] = [];
            while (picked.length < count && remaining.length > 0) {
                picked.push(remaining.splice(controllers.random.pickIndex(remaining.length), 1)[0]);
            }
            return toResolved(picked);
        }

        if (target.type === 'multi-choice') {
            // Evaluate the bounds once, never beyond the cards there are: the prompt reads them from the carried target
            const bounds = this.getMultiChoiceBounds(target, controllers, context);
            const max = Math.min(bounds.max, candidates.length);
            const min = Math.min(bounds.min, max);
            if (max === 0) {
                // Choosing no cards needs no prompt
                return toResolved([]);
            }
            if (min === candidates.length) {
                // Every card must be chosen, so there is nothing to ask
                return toResolved(candidates);
            }
            return { type: 'requires-selection', availableCards: candidates.map(candidate => candidate.card), target: { ...target, min, max }};
        }

        // single-choice
        if (candidates.length === 1) {
            return toResolved(candidates);
        }

        return { type: 'requires-selection', availableCards: candidates.map(candidate => candidate.card), target };
    }

    /**
     * Resolves an unresolved `CardTarget` to the actual matching `GameCard`s in its zone, filtered by
     * `criteria` if given. Used directly by `SearchEffectHandler`, which decides for itself how many of
     * the matches to take rather than going through the `ResolutionRequirement`/`PendingCardSelection` pipeline.
     */
    static getAvailableCards(
        target: CardTarget,
        controllers: Controllers,
        context: EffectContext,
    ): GameCard[] {
        if (target.type === 'resolved') {
            throw new Error('getAvailableCards does not support an already-resolved CardTarget - use resolveTarget instead');
        }
        return this.getCandidates(target, controllers, context).map(candidate => candidate.card);
    }

    /**
     * The players whose zone a target looks in.
     */
    static getZoneOwners(target: UnresolvedCardTarget, sourcePlayer: number): number[] {
        if (target.player === 'both') {
            return [ sourcePlayer, getRelativePlayer('opponent', sourcePlayer) ];
        }
        return [ getRelativePlayer(target.player, sourcePlayer) ];
    }

    /**
     * The cards a target can pick from: its zone (narrowed to the deck window, if any) in each owner's
     * cards, then filtered by criteria.
     */
    private static getCandidates(target: UnresolvedCardTarget, controllers: Controllers, context: EffectContext): CardCandidate[] {
        const candidates = this.getZoneOwners(target, context.sourcePlayer).flatMap(playerId => this.getCardsInZone(playerId, target, controllers, context)
            .map(card => ({ card, playerId })));
        if (!target.criteria) {
            return candidates;
        }
        const matching = new Set(CardCriteriaFilter.filter(candidates.map(candidate => candidate.card), target.criteria, controllers.cardRepository.cardRepository));
        return candidates.filter(candidate => matching.has(candidate.card));
    }

    /**
     * The cards in a player's zone; for a deck window, the top `n` cards, topmost first.
     */
    static getCardsInZone(playerId: number, zone: CardZone, controllers: Controllers, context: EffectContext): GameCard[] {
        const cards = this.getCardsAtLocation(playerId, zone.location, controllers);
        if (zone.location !== 'deck' || !zone.window) {
            return cards;
        }
        // The top of the deck is the end of the array
        const n = Math.min(resolveCount(zone.window.n, controllers, context), cards.length);
        return n === 0 ? [] : cards.slice(-n).reverse();
    }

    /**
     * Checks whether a card target has any matching cards (ignoring `filter`/`dependsOn` -
     * those are only evaluated once the earlier requirement they depend on is resolved).
     * Used for the coarse availability pre-check in `EffectApplier.canApplyEffect`; handlers
     * should implement their own `canApply` for anything that needs the filtered result.
     */
    static isTargetAvailable(
        target: CardTarget | undefined,
        handlerData: HandlerData,
        context: EffectContext,
        cardRepository: CardRepository,
    ): boolean {
        if (!target) {
            return false;
        }

        if (target.type === 'resolved') {
            return target.cards.length > 0;
        }

        if (this.getPickCountFromView(target, handlerData, cardRepository, context.sourcePlayer) === 0) {
            // Known to pick nothing, so there is nothing to do
            return false;
        }

        const available = this.getZoneOwners(target, context.sourcePlayer).reduce((total, playerId) => {
            const cards = this.getCardsAtLocationFromHandlerData(playerId, target.location, context.sourcePlayer, handlerData);
            if (cards === undefined) {
                // No visibility into this player's cards at this location (e.g. opponent's hand/deck) -
                // fall back to a size check only, ignoring criteria.
                return total + this.getLocationSize(playerId, target.location, handlerData);
            }
            const filtered = target.criteria ? CardCriteriaFilter.filter(cards, target.criteria, cardRepository) : cards;
            return total + filtered.length;
        }, 0);
        return available >= this.getRequiredCountFromView(target, handlerData, cardRepository, context.sourcePlayer);
    }

    /**
     * How many matching cards a target needs to do anything, as far as a player's view can tell: a choice needs
     * at least as many as it must pick, and every target needs at least one. A count the view can't evaluate
     * (e.g. a coin flip) is taken as 1, and a count that depends on earlier effects of the same card requires nothing.
     */
    private static getRequiredCountFromView(target: UnresolvedCardTarget, handlerData: HandlerData, cardRepository: CardRepository, sourcePlayer: number): number {
        if (target.type !== 'multi-choice') {
            return 1;
        }
        const minimum = 'count' in target ? target.count : target.min;
        if (dependsOnEarlierEffects(minimum)) {
            // Earlier effects of the same card may yet provide the cards, so nothing can be required up front
            return 0;
        }
        return Math.max(1, getCountFromView(minimum, handlerData, cardRepository, sourcePlayer));
    }

    /**
     * The most cards a target could pick, as far as a player's view can tell: its count and deck window,
     * where either the view can't evaluate (e.g. a coin flip) is taken as 1. Every other target can pick
     * as many cards as match, so has no limit here.
     */
    static getPickCountFromView(target: UnresolvedCardTarget, handlerData: HandlerData, cardRepository: CardRepository, sourcePlayer: number): number {
        const limits: number[] = [];
        if (target.type === 'random' || target.type === 'multi-choice' && 'count' in target) {
            limits.push(getCountFromView(target.count, handlerData, cardRepository, sourcePlayer));
        }
        if (target.type === 'multi-choice' && 'max' in target && target.max !== undefined) {
            limits.push(getCountFromView(target.max, handlerData, cardRepository, sourcePlayer));
        }
        if (target.location === 'deck' && target.window) {
            limits.push(getCountFromView(target.window.n, handlerData, cardRepository, sourcePlayer));
        }
        return Math.min(Infinity, ...limits);
    }

    /**
     * The fewest and most cards a multi-choice asks for; without a max, it may pick every matching card.
     */
    private static getMultiChoiceBounds(target: MultiChoiceCardTarget, controllers: Controllers, context: EffectContext): { min: number; max: number } {
        if ('count' in target) {
            const count = resolveCount(target.count, controllers, context);
            return { min: count, max: count };
        }
        return {
            min: resolveCount(target.min, controllers, context),
            max: target.max === undefined ? Infinity : resolveCount(target.max, controllers, context),
        };
    }

    /**
     * Gets available cards from a specific location (hand, deck or discard).
     */
    static getCardsAtLocation(
        playerId: number,
        location: CardLocation,
        controllers: Controllers,
    ): GameCard[] {
        switch (location) {
            case 'hand':
                return [ ...controllers.hand.getHand(playerId) ];
            case 'deck':
                return [ ...controllers.deck.getDeck(playerId) ];
            case 'discard':
                return [ ...controllers.discard.getDiscardPile(playerId) ];
        }
    }

    /**
     * Card visibility from a HandlerData view: the acting player's own hand and every discard pile;
     * deck contents are always hidden (public sizes only).
     */
    private static getCardsAtLocationFromHandlerData(
        playerId: number,
        location: CardLocation,
        sourcePlayer: number,
        handlerData: HandlerData,
    ): GameCard[] | undefined {
        if (location === 'hand' && playerId === sourcePlayer) {
            return handlerData.hand.hand;
        }
        if (location === 'discard') {
            return handlerData.discard[playerId] ?? [];
        }
        return undefined;
    }

    private static getLocationSize(
        playerId: number,
        location: CardLocation,
        handlerData: HandlerData,
    ): number {
        if (location === 'hand') {
            return handlerData.hand.sizes[playerId] ?? 0;
        }
        if (location === 'deck') {
            return handlerData.deck.sizes[playerId] ?? 0;
        }
        return 0;
    }
}
