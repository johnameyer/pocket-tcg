import { Message, Presentable } from '@cards-ts/core';

/** A player resolved a conditional-delegation/choice effect. */
export class ChoiceDelegationMessage extends Message {
    readonly type = 'choice-delegation';

    constructor(components: Presentable[]) {
        super(components);
    }
}
