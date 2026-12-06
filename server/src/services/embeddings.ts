// Embeddings from any OpenAI-compatible service (RAG-2, docs/decisions/0021): OpenAI's own by
// default, or another that speaks the same API (xAI, a local server), by EMBEDDING_API_URL.
import OpenAI from 'openai';
import type { AppConfig } from '../config';
import type { Embedder } from './document-search';

export { OPENAI_API_URL } from '../config';
/**
 * The vector length asked for. OpenAI's text-embedding-3 models can shorten their vectors with
 * little loss of quality; 512 keeps the committed index small. Services that can't shorten
 * ignore it, and the index records the length that came back.
 */
export const EMBEDDING_DIMENSIONS = 512;
/** One question's embedding normally takes well under a second; the offline ingest allows more. */
export const EMBEDDING_TIMEOUT_MS = 10_000;

export type EmbeddingSettings = NonNullable<AppConfig['documentSearch']>;

export function openAiCompatibleEmbedder(
  settings: EmbeddingSettings,
  {
    fetch,
    dimensions = EMBEDDING_DIMENSIONS,
    timeoutMs = EMBEDDING_TIMEOUT_MS,
  }: { fetch?: typeof globalThis.fetch; dimensions?: number; timeoutMs?: number } = {},
): Embedder {
  // Every setting is passed, so nothing is read from the package's own environment variables.
  const client = new OpenAI({
    apiKey: settings.apiKey,
    baseURL: settings.apiUrl,
    organization: null,
    project: null,
    timeout: timeoutMs,
    maxRetries: 1,
    ...(fetch && { fetch }),
  });
  return {
    model: settings.model,
    async embed(texts, signal) {
      const response = await client.embeddings.create(
        { model: settings.model, input: texts, dimensions, encoding_format: 'float' },
        { ...(signal && { signal }) },
      );
      // The service may answer in any order; each item says which input it belongs to.
      return [...response.data].sort((a, b) => a.index - b.index).map((item) => item.embedding);
    },
  };
}
