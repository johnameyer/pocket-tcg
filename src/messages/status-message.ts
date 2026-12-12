import { GameOverMessage, KnockedOutMessage, AttackResultMessage, EvolutionMessage, CardPlayedMessage, ToolPlayedMessage } from './status/index.js';

export type StatusMessage = GameOverMessage | KnockedOutMessage | AttackResultMessage | EvolutionMessage | CardPlayedMessage | ToolPlayedMessage;
