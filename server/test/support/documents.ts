// The committed document index and golden questions (RAG-2..4), and an embedder that answers
// from the golden questions' committed vectors: retrieval in tests is real, with no network call.
import { readFileSync } from 'node:fs';
import type { GoldenSet } from '../../scripts/eval-search';
import {
  createDocumentSearch,
  GOLDEN_PATH,
  INDEX_PATH,
  type DocumentIndex,
  type DocumentSearch,
  type Embedder,
} from '../../src/services/document-search';

export const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8')) as DocumentIndex;
export const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as GoldenSet;

/** A golden question the documents answer, and one they don't. */
export const COVERED = golden.questions[0]!.question;
export const OFF_TOPIC = golden.offTopic[0]!.question;

/** Knows only the golden questions; records every text it was asked to embed. */
export function goldenEmbedder(): Embedder & { asked: string[][] } {
  const known = new Map(
    [...golden.questions, ...golden.offTopic].map(({ question, vector }) => [question, vector!]),
  );
  const asked: string[][] = [];
  return {
    model: index.model,
    asked,
    embed(texts) {
      asked.push(texts);
      return Promise.resolve(
        texts.map((text) => {
          const vector = known.get(text);
          if (!vector) throw new Error(`not a golden question: ${text}`);
          return vector;
        }),
      );
    },
  };
}

/** The real search over the committed index, with the golden embedder. */
export function goldenSearch(): DocumentSearch & { embedder: ReturnType<typeof goldenEmbedder> } {
  const embedder = goldenEmbedder();
  return { ...createDocumentSearch({ index, embedder }), embedder };
}
