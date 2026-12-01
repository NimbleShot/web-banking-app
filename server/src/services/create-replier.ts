// Builds the help chat's replier that CHAT_REPLIER names (docs/decisions/0019).
import type { Logger } from 'pino';
import { type AppConfig, ConfigError } from '../config';
import { cannedReplier, type Replier } from './chat';
import { createModelReplier } from './chat-model';

/**
 * The fixed answers, or the model service at LLM_API_URL (CB-2). The switch is exhaustive: another
 * CHAT_REPLIER value fails to compile here until it gets its replier.
 */
export function createReplier(
  config: Pick<AppConfig, 'chatReplier' | 'llm'>,
  logger: Logger,
): Replier {
  switch (config.chatReplier) {
    case 'canned':
      return cannedReplier;
    case 'llm':
      // loadConfig sets these exactly when CHAT_REPLIER=llm; a config built by hand may not.
      if (!config.llm) {
        throw new ConfigError(['CHAT_REPLIER=llm needs LLM_API_URL, LLM_MODEL and LLM_API_KEY']);
      }
      return createModelReplier(config.llm, { logger });
    default: {
      const unhandled: never = config.chatReplier;
      throw new Error(`no replier is built for CHAT_REPLIER=${String(unhandled)}`);
    }
  }
}
