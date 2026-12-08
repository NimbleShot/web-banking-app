// Searching the public documents by meaning (RAG-2, docs/decisions/0021).
//
// Offline, `scripts/ingest-documents.ts` cuts each document into passages (one per "## " section,
// long ones split at paragraphs), turns each passage into a vector with an embedding model and
// writes documents/index.json. Online, the server loads that file once; a question is embedded
// with the same model and compared with every passage by cosine similarity. The closest passages
// above a minimum score are the search's answer. No vector database: a few hundred passages are
// searched in well under a millisecond.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ConfigError } from '../config';
import { DOCUMENTS_DIR, documentLink, type BankDocument } from './bank-documents';
import { openAiCompatibleEmbedder, type EmbeddingSettings } from './embeddings';

export const INDEX_PATH = path.join(DOCUMENTS_DIR, 'index.json');
export const GOLDEN_PATH = path.join(DOCUMENTS_DIR, 'golden.json');

/** A passage longer than this is split at paragraph boundaries. */
export const MAX_PASSAGE_CHARS = 1200;
/** How many passages a search returns by default. */
export const DEFAULT_RESULTS = 5;
/**
 * Per embedding model, the score below which a passage is not an answer. Scores are on each
 * model's own scale, so each is measured with `npm run eval:search -w server`: it must sit above
 * the highest off-topic question's score and below the lowest best score of a golden question.
 */
export const MIN_SCORES: Readonly<Record<string, number>> = {
  // 2026-12-06, 144 passages: off-topic at most 0.412 ("What is the capital of Australia?"),
  // golden questions' best at least 0.450 ("What are agorot?"). A narrow gap.
  'qwen3-embedding:0.6b': 0.43,
  // 2026-12-07, 144 passages: off-topic at most 0.231 ("What's a good recipe for shakshuka?"),
  // golden questions' best at least 0.304 ("Can I turn the animations off?"). The middle.
  'text-embedding-3-small': 0.27,
};

/** The measured minimum score for `model`; throws for a model never measured. */
export function minScoreFor(model: string): number {
  const score = MIN_SCORES[model];
  if (score === undefined) {
    throw new ConfigError([
      `No minimum search score is measured for the embedding model ${model}: run ` +
        '`npm run eval:search -w server` and add one to MIN_SCORES in src/services/document-search.ts',
    ]);
  }
  return score;
}

export type Passage = {
  /** `<slug>#<n>`, unique in the index. */
  id: string;
  slug: string;
  title: string;
  section: string;
  /** The section's words, without its heading. */
  text: string;
};

export type IndexedPassage = Passage & { vector: number[] };

export type DocumentIndex = {
  /** The embedding model the vectors came from; a question must be embedded with the same one. */
  model: string;
  dimensions: number;
  passages: IndexedPassage[];
};

export type SearchHit = Passage & { score: number; link: string };

/** Turns texts into vectors; the one call that leaves the server. */
export type Embedder = {
  readonly model: string;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
};

/**
 * What is embedded for a passage: the document's title and the section's heading first, so a
 * passage that never repeats them ("It is free.") still carries what it is about.
 */
export function embeddingText(passage: Passage): string {
  return `${passage.title} › ${passage.section}\n\n${passage.text}`;
}

/** Groups paragraphs into pieces of at most `max` characters; a "### " heading stays with what follows. */
function pack(paragraphs: string[], max: number): string[] {
  const units: string[] = [];
  for (let i = 0; i < paragraphs.length; i++) {
    const paragraph = paragraphs[i]!;
    if (paragraph.startsWith('### ') && i + 1 < paragraphs.length) {
      units.push(`${paragraph}\n\n${paragraphs[++i]!}`);
    } else {
      units.push(paragraph);
    }
  }
  const pieces: string[] = [];
  let current = '';
  for (const unit of units) {
    if (current && current.length + unit.length + 2 > max) {
      pieces.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${unit}` : unit;
  }
  if (current) pieces.push(current);
  return pieces;
}

/** A document's passages: one per "## " section, a long section in several. The notice is skipped. */
export function chunkDocument(document: BankDocument, max = MAX_PASSAGE_CHARS): Passage[] {
  const sections = document.text.split(/^## /m).slice(1);
  const passages: Passage[] = [];
  for (const section of sections) {
    const newline = section.indexOf('\n');
    const heading = section.slice(0, newline).trim();
    const paragraphs = section
      .slice(newline + 1)
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean);
    for (const text of pack(paragraphs, max)) {
      passages.push({
        id: `${document.slug}#${passages.length + 1}`,
        slug: document.slug,
        title: document.title,
        section: heading,
        text,
      });
    }
  }
  return passages;
}

/** How alike two vectors point: 1 the same direction, 0 unrelated. */
export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

/** The `limit` passages closest to `query`, best first, dropping those under `minScore`. */
export function rank(
  index: DocumentIndex,
  query: readonly number[],
  limit = DEFAULT_RESULTS,
  minScore = minScoreFor(index.model),
): SearchHit[] {
  return index.passages
    .map(({ vector, ...passage }) => ({
      ...passage,
      score: cosine(query, vector),
      link: documentLink(passage.slug, passage.section),
    }))
    .filter((hit) => hit.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Reads the committed index; refuses a missing one, or one built with another embedding model. */
export function loadIndex(expectedModel: string, file = INDEX_PATH): DocumentIndex {
  const rebuild = 'run `npm run ingest:documents -w server`';
  let index: DocumentIndex;
  try {
    index = JSON.parse(readFileSync(file, 'utf8')) as DocumentIndex;
  } catch {
    throw new ConfigError([`DOCUMENT_SEARCH=on needs the document index ${file}: ${rebuild}`]);
  }
  if (index.model !== expectedModel) {
    throw new ConfigError([
      `The document index was built with ${index.model || 'no model'}, but EMBEDDING_MODEL is ` +
        `${expectedModel}: ${rebuild} again, or set EMBEDDING_MODEL to match`,
    ]);
  }
  return index;
}

export type DocumentSearch = {
  /** The closest passages to a question, best first; empty when none is close enough. */
  search(query: string, options?: { limit?: number; signal?: AbortSignal }): Promise<SearchHit[]>;
};

export function createDocumentSearch(deps: {
  index: DocumentIndex;
  embedder: Embedder;
  minScore?: number;
}): DocumentSearch {
  return {
    async search(query, options = {}) {
      const [vector] = await deps.embedder.embed([query], options.signal);
      return rank(deps.index, vector!, options.limit, deps.minScore);
    },
  };
}

/**
 * The server's search: the committed index, checked against the configured model, and the
 * embedding service that turns each question into a vector. Throws, stopping the start, when
 * the index is missing or was built with another model.
 */
export function buildDocumentSearch(
  settings: EmbeddingSettings,
  options: { indexPath?: string; fetch?: typeof globalThis.fetch } = {},
): DocumentSearch & { passages: number; model: string } {
  const index = loadIndex(settings.model, options.indexPath);
  // Checked now, so a model without a measured minimum stops the start, not the first question.
  minScoreFor(index.model);
  const embedder = openAiCompatibleEmbedder(settings, {
    ...(options.fetch && { fetch: options.fetch }),
    dimensions: index.dimensions,
  });
  return {
    ...createDocumentSearch({ index, embedder }),
    passages: index.passages.length,
    model: index.model,
  };
}
