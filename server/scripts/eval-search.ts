// Measures the document search (RAG-2, docs/decisions/0021) on the golden questions in
// documents/golden.json: for each, where its expected document first appears in the results,
// then recall@1/3/5 and the mean reciprocal rank. The off-topic questions show how high an
// unrelated question scores, which the model's minimum score (MIN_SCORES) must stay above.
//
//   npm run eval:search -w server            with the committed question vectors (no network)
//   npm run eval:search -w server -- --live  embeds the questions again (one request)
import { readFileSync } from 'node:fs';
import {
  GOLDEN_PATH,
  INDEX_PATH,
  MIN_SCORES,
  rank,
  type DocumentIndex,
} from '../src/services/document-search';
import { embedderFromEnv } from './ingest-documents';

export type GoldenSet = {
  about?: string;
  model: string;
  dimensions: number;
  questions: { question: string; expect: string[]; vector?: number[] }[];
  offTopic: { question: string; vector?: number[] }[];
};

export type Evaluation = {
  /** Per question: the 1-based rank of the first passage from an expected document, or null. */
  rows: {
    question: string;
    expect: string[];
    rank: number | null;
    top: { slug: string; score: number }[];
  }[];
  recallAt: (k: number) => number;
  mrr: number;
  /** The best score each off-topic question reaches, before any minimum. */
  offTopicBest: { question: string; score: number }[];
};

/** Ranks every passage (no minimum score) so a miss shows where the answer really was. */
export function evaluate(index: DocumentIndex, golden: GoldenSet): Evaluation {
  const rows = golden.questions.map(({ question, expect, vector }) => {
    if (!vector) throw new Error(`No vector for "${question}": run ingest:documents`);
    const hits = rank(index, vector, index.passages.length, -1);
    const at = hits.findIndex((hit) => expect.includes(hit.slug));
    return {
      question,
      expect,
      rank: at === -1 ? null : at + 1,
      top: hits.slice(0, 3).map(({ slug, score }) => ({ slug, score })),
    };
  });
  const recallAt = (k: number) =>
    rows.filter((row) => row.rank !== null && row.rank <= k).length / rows.length;
  const mrr = rows.reduce((sum, row) => sum + (row.rank ? 1 / row.rank : 0), 0) / rows.length;
  const offTopicBest = golden.offTopic.map(({ question, vector }) => {
    if (!vector) throw new Error(`No vector for "${question}": run ingest:documents`);
    return { question, score: rank(index, vector, 1, -1)[0]?.score ?? 0 };
  });
  return { rows, recallAt, mrr, offTopicBest };
}

async function main(): Promise<void> {
  const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8')) as DocumentIndex;
  const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as GoldenSet;
  if (process.argv.includes('--live')) {
    const embedder = embedderFromEnv(process.env);
    const asked = [...golden.questions, ...golden.offTopic];
    const vectors = await embedder.embed(asked.map(({ question }) => question));
    asked.forEach((entry, i) => (entry.vector = vectors[i]!));
  }
  const result = evaluate(index, golden);
  const pad = (text: string, width: number) => text.slice(0, width).padEnd(width);
  console.log(
    `${index.passages.length} passages, ${index.model}, ${index.dimensions} dimensions\n`,
  );
  for (const row of result.rows) {
    const top = row.top.map(({ slug, score }) => `${slug} ${score.toFixed(3)}`).join(' · ');
    console.log(
      `${row.rank === 1 ? '✓' : row.rank && row.rank <= 3 ? '~' : '✗'} ${pad(row.question, 58)} rank ${row.rank ?? '–'}  ${top}`,
    );
  }
  const best = result.rows.map((row) => row.top[0]?.score ?? 0);
  console.log(
    `\nrecall@1 ${result.recallAt(1).toFixed(2)} · recall@3 ${result.recallAt(3).toFixed(2)} · recall@5 ${result.recallAt(5).toFixed(2)} · MRR ${result.mrr.toFixed(3)}`,
  );
  console.log(
    `golden questions' best score: lowest ${Math.min(...best).toFixed(3)}, median ${best.sort((a, b) => a - b)[Math.floor(best.length / 2)]!.toFixed(3)}`,
  );
  for (const { question, score } of result.offTopicBest) {
    console.log(`off-topic ${score.toFixed(3)}  ${question}`);
  }
  console.log(
    `Minimum score for ${index.model}: ${MIN_SCORES[index.model] ?? 'not measured yet'}. It should sit above ` +
      "every off-topic score and below the lowest golden question's best score.",
  );
}

if (require.main === module) void main();
