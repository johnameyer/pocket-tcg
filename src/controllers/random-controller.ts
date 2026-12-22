import { GenericControllerProvider, GlobalController } from '@cards-ts/core';

export type RandomState = {
    mockedSelections: number[];
    mockedSelectionIndex: number;
};

/**
 * Controller that provides random index selection, supporting mocked results for testing.
 */
export class RandomController extends GlobalController<RandomState, {}> {
    validate() {
        // No validation needed
    }

    /**
     * Pick a random index in the range [0, count).
     * Uses mocked selections if available (FIFO order).
     */
    pickIndex(count: number): number {
        if (count <= 0) {
            throw new Error('count must be positive');
        }
        if (this.state.mockedSelections.length > 0) {
            return this.state.mockedSelections.splice(0, 1)![0] % count;
        }
        return Math.floor(Math.random() * count);
    }

    /**
     * Pick `count` items uniformly at random from `candidates`.
     *
     * With `allowRepeats` each pick is independent, so the same candidate may be picked
     * repeatedly and exactly `count` items are returned. Without it picks are distinct
     * (each candidate at most once) and at most `candidates.length` items are returned.
     * Returns an empty array when there are no candidates.
     */
    pickMany<T>(candidates: readonly T[], count: number, allowRepeats: boolean): T[] {
        const remaining = [ ...candidates ];
        const picks: T[] = [];
        const total = allowRepeats || remaining.length === 0 ? count : Math.min(count, remaining.length);
        for (let i = 0; i < total; i++) {
            const idx = this.pickIndex(remaining.length);
            picks.push(remaining[idx]);
            if (!allowRepeats) {
                remaining.splice(idx, 1);
            }
        }
        return picks;
    }

    setMockedSelections(selections: number[]): void {
        this.state.mockedSelections = selections;
        this.state.mockedSelectionIndex = 0;
    }

    clearMockedSelections(): void {
        this.state.mockedSelections = [];
        this.state.mockedSelectionIndex = 0;
    }
}

export class RandomControllerProvider implements GenericControllerProvider<RandomState, {}, RandomController> {
    controller(state: RandomState, controllers: {}): RandomController {
        return new RandomController(state, controllers);
    }

    initialState(): RandomState {
        return {
            mockedSelections: [],
            mockedSelectionIndex: 0,
        };
    }

    dependencies() {
        return {} as const;
    }
}
