// Builds the assistant (AI-1, docs/decisions/0020). Its own module, loaded only when
// CHAT_REPLIER=assistant, so a server on the other repliers never loads the model libraries.
import { ChatAnthropic } from '@langchain/anthropic';
import type { Logger } from 'pino';
import type { Repositories } from '../app';
import type { Clock } from '../clock';
import { type AppConfig, ConfigError } from '../config';
import { createAssistantReplier, RUN_TIMEOUT_MS } from './assistant';
import type { Replier } from './chat';

/** Room for the model's thinking as well as its words (thinking counts toward the cap). */
export const ASSISTANT_MAX_TOKENS = 4096;

export function createAssistant(
  config: Pick<AppConfig, 'assistant'>,
  logger: Logger,
  deps: { repositories: Pick<Repositories, 'users' | 'transactions'>; clock: Clock },
): Replier {
  if (!config.assistant) {
    throw new ConfigError(['CHAT_REPLIER=assistant needs LLM_MODEL and LLM_API_KEY']);
  }
  // Every setting is passed, so nothing is read from the package's own environment variables.
  const model = new ChatAnthropic({
    model: config.assistant.model,
    apiKey: config.assistant.apiKey,
    maxTokens: ASSISTANT_MAX_TOKENS,
    maxRetries: 0,
    clientOptions: { timeout: RUN_TIMEOUT_MS },
  });
  return createAssistantReplier({
    model,
    users: deps.repositories.users,
    transactions: deps.repositories.transactions,
    clock: deps.clock,
    logger,
  });
}
