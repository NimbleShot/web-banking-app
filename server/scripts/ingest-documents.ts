// Builds the document index (RAG-2, docs/decisions/0021): cuts every document into passages,
// embeds them with EMBEDDING_MODEL (server/.env) and writes documents/index.json; embeds the
// golden questions into documents/golden.json the same way. Run after any change to the
// documents, or to the embedding model, and commit both files. Tests and CI never run it.
//
//   npm run ingest:documents -w server
import { readFileSync, writeFileSync } from 'node:fs';
import { readDocuments } from '../src/services/bank-documents';
import {
  chunkDocument,
  embeddingText,
  GOLDEN_PATH,
  INDEX_PATH,
  type DocumentIndex,
} from '../src/services/document-search';
import { OPENAI_API_URL, openAiCompatibleEmbedder } from '../src/services/embeddings';
import type { GoldenSet } from './eval-search';

/**
 * Inputs per embedding request, and how long one may take: small enough for a model running on a
 * CPU (a local one), where a batch of whole passages takes seconds.
 */
const BATCH = 16;
const BATCH_TIMEOUT_MS = 120_000;

/** Six decimals are plenty for cosine similarity and keep the committed file small. */
const rounded = (vector: number[]): number[] => vector.map((x) => Math.round(x * 1e6) / 1e6);

export function embedderFromEnv(env: NodeJS.ProcessEnv) {
  const model = env['EMBEDDING_MODEL']?.trim();
  const apiKey = env['EMBEDDING_API_KEY']?.trim();
  if (!model || !apiKey)
    throw new Error('Set EMBEDDING_MODEL and EMBEDDING_API_KEY in server/.env');
  const apiUrl = (env['EMBEDDING_API_URL']?.trim() || OPENAI_API_URL).replace(/\/$/, '');
  return openAiCompatibleEmbedder({ apiUrl, model, apiKey }, { timeoutMs: BATCH_TIMEOUT_MS });
}

async function main(): Promise<void> {
  const embedder = embedderFromEnv(process.env);
  const passages = readDocuments().flatMap((document) => chunkDocument(document));
  const started = Date.now();
  const vectors: number[][] = [];
  for (let at = 0; at < passages.length; at += BATCH) {
    const batch = passages.slice(at, at + BATCH);
    vectors.push(...(await embedder.embed(batch.map(embeddingText))));
  }
  const dimensions = vectors[0]?.length ?? 0;
  const index: DocumentIndex = {
    model: embedder.model,
    dimensions,
    passages: passages.map((passage, i) => ({ ...passage, vector: rounded(vectors[i]!) })),
  };
  writeFileSync(INDEX_PATH, `${JSON.stringify(index)}\n`);

  const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as GoldenSet;
  const asked = [...golden.questions, ...golden.offTopic];
  const questionVectors = await embedder.embed(asked.map(({ question }) => question));
  asked.forEach((entry, i) => (entry.vector = rounded(questionVectors[i]!)));
  golden.model = embedder.model;
  golden.dimensions = dimensions;
  writeFileSync(GOLDEN_PATH, `${JSON.stringify(golden, null, 2)}\n`);

  const documents = new Set(passages.map(({ slug }) => slug)).size;
  console.log(
    `${passages.length} passages from ${documents} documents and ${asked.length} golden questions ` +
      `embedded with ${embedder.model} (${dimensions} dimensions) in ${Date.now() - started} ms`,
  );
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const { status, message } = error as { status?: number; message?: string };
    console.error(`ingest failed: ${status ?? message}`);
    process.exitCode = 1;
  });
}
