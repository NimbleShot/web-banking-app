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
import type { DocumentSearch } from './document-search';
import type { Tracing } from './tracing';
import type { Replier } from './chat';

/** The provider's own API. */
export const ANTHROPIC_API_URL = 'https://api.anthropic.com';

/** Room for the model's thinking as well as its words (thinking counts toward the cap). */
export const ASSISTANT_MAX_TOKENS = 4096;

export type AssistantStorage = {
  repositories: Pick<Repositories, 'users' | 'transactions'>;
  clock: Clock;
  /** With MongoDB, conversations are saved there; without it, in memory. */
  client?: mongo.MongoClient;
  /** Langfuse tracing (AI-4), started once by the server when configured. */
  tracing?: Tracing;
  /** The public documents' search (RAG-5), when document search is on. */
  documents?: DocumentSearch;
};

/**
 * The saver, keeping only each conversation's newest checkpoint (AI-3). A run continues from it
 * and GET reads it; every older one is a full copy of the history that nothing reads, so keeping
 * them would grow a conversation's storage with the square of its length.
 */
class NewestCheckpointSaver extends MongoDBSaver {
  override async put(...args: Parameters<MongoDBSaver['put']>) {
    const saved = await super.put(...args);
    const { thread_id, checkpoint_ns = '', checkpoint_id } = saved.configurable ?? {};
    // Checkpoint ids sort by time: the saver itself finds the newest by this order.
    const older = { thread_id, checkpoint_ns, checkpoint_id: { $lt: checkpoint_id } };
    await Promise.all([
      this.db.collection(this.checkpointCollectionName).deleteMany(older),
      this.db.collection(this.checkpointWritesCollectionName).deleteMany(older),
    ]);
    return saved;
  }
}

/**
 * The conversations' store (AI-3): MongoDB's `checkpoints` collections beside the app's own, or
 * memory. The saver is typed for its own 6.x driver; the app's 7.x client serves the same calls.
 * Its indexes are made at start-up; one that can't be made stops the start.
 */
export async function conversationStore(client: mongo.MongoClient | undefined) {
  if (!client) return new MemorySaver();
  const saver = new NewestCheckpointSaver({ client: client as unknown as never });
  const failures = await saver.setup();
  if (failures.length > 0) {
    throw new AggregateError(failures, 'The conversation store could not make its indexes');
  }
  return saver;
}

export async function createAssistant(
  config: Pick<AppConfig, 'assistant'>,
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
    // Named, so no ANTHROPIC_* environment variable can send the key elsewhere.
    anthropicApiUrl: ANTHROPIC_API_URL,
    maxTokens: ASSISTANT_MAX_TOKENS,
    maxRetries: 0,
    clientOptions: { timeout: RUN_TIMEOUT_MS },
  });
  return createAssistantReplier({
    model,
    checkpointer: await conversationStore(deps.client),
    // Started once by the server and shared with the document bot (docs/decisions/0021).
    ...(deps.tracing && { tracing: deps.tracing }),
    ...(deps.documents && { documents: deps.documents }),
    users: deps.repositories.users,
    transactions: deps.repositories.transactions,
    clock: deps.clock,
    logger,
  });
}
