// Builds the help chat's replier that CHAT_REPLIER names (docs/decisions/0019, 0020).
import type { Logger } from 'pino';
import type { Repositories } from '../app';
import type { Clock } from '../clock';
import { type AppConfig, ConfigError } from '../config';
import { cannedReplier, type Replier } from './chat';
import { createModelReplier } from './chat-model';
import type { Tracing } from './tracing';

/**
 * The fixed answers or the model service at LLM_API_URL (CB-2). The switch is exhaustive: another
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
    case 'assistant':
      throw new Error('The assistant is built by buildReplier, which loads its libraries');
    default: {
      const unhandled: never = config.chatReplier;
      throw new Error(`no replier is built for CHAT_REPLIER=${String(unhandled)}`);
    }
  }
}

/**
 * Any replier, the assistant included (AI-1). The assistant's model libraries are loaded only
 * here, only when it is chosen, so the other repliers start as fast as before.
 */
export function buildReplier(
  config: Pick<AppConfig, 'chatReplier' | 'llm' | 'assistant' | 'tracing'>,
  logger: Logger,
  deps: { repositories: Pick<Repositories, 'users' | 'transactions'>; clock: Clock } & {
    client?: import('mongoose').mongo.MongoClient;
    tracing?: Tracing;
    /** The public documents' search, for the assistant's document tool (RAG-5). */
    documents?: import('./document-search').DocumentSearch;
  },
): Promise<Replier> {
  if (config.chatReplier !== 'assistant') return Promise.resolve(createReplier(config, logger));
  // A CommonJS require, so it resolves like the static imports in the build, tsx and Jest.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when chosen
  const { createAssistant } = require('./create-assistant') as typeof import('./create-assistant');
  return createAssistant(config, logger, deps);
}
