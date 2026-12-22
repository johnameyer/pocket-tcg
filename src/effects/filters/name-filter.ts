import { NameFilter as NameFilterType } from '../../repository/criteria/name-filter.js';

/**
 * Utility class for matching card names against NameFilter criteria.
 * The single place name matching is defined, shared by every criteria filter.
 */
export class NameFilter {
    /**
     * Checks if a card name matches the provided filter (case-sensitive).
     *
     * @param name The card name to check
     * @param filter The filter (exact list or substring)
     * @returns True if the name matches the filter
     */
    static matches(name: string, filter: NameFilterType): boolean {
        if (Array.isArray(filter)) {
            return filter.includes(name);
        }

        return name.includes(filter.contains);
    }
}
