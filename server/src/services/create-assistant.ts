// Builds the assistant (AI-1, docs/decisions/0020). Its own module, loaded only when
// CHAT_REPLIER=assistant, so a server on the other repliers never loads the model libraries.
import { ChatAnthropic } from '@langchain/anthropic';
import { MemorySaver } from '@langchain/langgraph';
import { MongoDBSaver } from '@langchain/langgraph-checkpoint-mongodb';
import type { mongo } from 'mongoose';
import type { Logger } from 'pino';
import type { Repositories } from '../app';
import type { Clock } from '../clock';
import { type AppConfig, ConfigError } from '../config';
import { createAssistantReplier, RUN_TIMEOUT_MS } from './assistant';
import { startTracing } from './tracing';
import type { Replier } from './chat';

/** Room for the model's thinking as well as its words (thinking counts toward the cap). */
export const ASSISTANT_MAX_TOKENS = 4096;

export type AssistantStorage = {
  repositories: Pick<Repositories, 'users' | 'transactions'>;
  clock: Clock;
  /** With MongoDB, conversations are saved there; without it, in memory. */
  client?: mongo.MongoClient;
};

/**
 * The conversations' store (AI-3): MongoDB's `checkpoints` collections beside the app's own, or
 * memory. The saver is typed for its own 6.x driver; the app's 7.x client serves the same calls.
 */
export async function conversationStore(client: mongo.MongoClient | undefined) {
  if (!client) return new MemorySaver();
  const saver = new MongoDBSaver({ client: client as unknown as never });
  await saver.setup();
  return saver;
}

export async function createAssistant(
  config: Pick<AppConfig, 'assistant' | 'tracing'>,
  logger: Logger,
  deps: AssistantStorage,
): Promise<Replier> {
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
    checkpointer: await conversationStore(deps.client),
    ...(config.tracing && { tracing: startTracing(config.tracing) }),
    users: deps.repositories.users,
    transactions: deps.repositories.transactions,
    clock: deps.clock,
    logger,
  });
}
