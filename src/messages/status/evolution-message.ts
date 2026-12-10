import { Message } from '@cards-ts/core';

export class EvolutionMessage extends Message {
    readonly type = 'evolution';

    constructor(
        public readonly fromName: string,
        public readonly toName: string,
        public readonly playerName: string,
        /**
         * Template id of the specific print evolved into. `toName` alone is ambiguous when
         * multiple prints share a display name (e.g. reprints across sets) - callers that need
         * to know exactly which card was played (card-usage analytics) should use this instead
         * of resolving `toName` back to a template id, which can silently pick the wrong print.
         */
        public readonly toTemplateId: string,
    ) {
        super([ `${playerName}'s ${fromName} evolved into ${toName}!` ]);
    }
}
