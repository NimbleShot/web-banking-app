// RAG-2: the documents searched by meaning (docs/decisions/0021). The committed index and the
// golden questions' committed vectors make retrieval real here without a network call; the
// embedding service is faked at its fetch.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { evaluate } from '../scripts/eval-search';
import { ConfigError, loadConfig } from '../src/config';
import { createLogger } from '../src/logger';
import { readDocuments, type BankDocument } from '../src/services/bank-documents';
import {
  buildDocumentSearch,
  chunkDocument,
  createDocumentSearch,
  INDEX_PATH,
  minScoreFor,
  rank,
} from '../src/services/document-search';
import { TEST_SECRETS } from './support/app';
import { golden, goldenEmbedder, index } from './support/documents';

const KEY = TEST_SECRETS.EMBEDDING_API_KEY;
const MODEL = 'an-embedding-model';
const env = (extra: Record<string, string | undefined>) => ({
  JWT_SECRET: TEST_SECRETS.JWT_SECRET,
  PASSCODE_SECRET: TEST_SECRETS.PASSCODE_SECRET,
  ...extra,
});
const problemsOf = (values: Record<string, string | undefined>): string[] => {
  try {
    loadConfig(env(values));
    return [];
  } catch (error) {
    return (error as ConfigError).problems;
  }
};

describe('[RAG-2] passages', () => {
  const document: BankDocument = {
    slug: 'sample',
    title: 'Sample',
    updated: '2026-12-06',
    text: [
      '# Sample',
      '> A notice that every document carries.',
      '## 1. Short section',
      'It is free.',
      '## 2. Questions',
      '### Can I?',
      'Yes.',
      '### May I?',
      `${'No. '.repeat(40)}`,
    ].join('\n\n'),
  };

  it('[RAG-2] one passage per section, the notice left out; a long section splits at paragraphs, a "### " heading staying with its answer', () => {
    const passages = chunkDocument(document, 100);
    expect(passages.map(({ id, section, text }) => ({ id, section, text }))).toEqual([
      { id: 'sample#1', section: '1. Short section', text: 'It is free.' },
      { id: 'sample#2', section: '2. Questions', text: '### Can I?\n\nYes.' },
      {
        id: 'sample#3',
        section: '2. Questions',
        text: `### May I?\n\n${'No. '.repeat(40).trim()}`,
      },
    ]);
    expect(passages.every(({ title, slug }) => title === 'Sample' && slug === 'sample')).toBe(true);
  });

  it('[RAG-2] the committed index holds every passage of the current documents, with its model and dimensions', () => {
    const current = readDocuments().flatMap((document) => chunkDocument(document));
    expect(
      index.passages.map(({ id, slug, title, section, text }) => ({
        id,
        slug,
        title,
        section,
        text,
      })),
    ).toEqual(current);
    expect(index.model).not.toBe('');
    expect(index.passages.every(({ vector }) => vector.length === index.dimensions)).toBe(true);
    expect(golden.model).toBe(index.model);
  });
});

describe('[RAG-2] search', () => {
  it('[RAG-2] the golden questions find an expected document in the first three at least 9 times in 10, and the off-topic ones find nothing', () => {
    const result = evaluate(index, golden);
    expect(result.recallAt(3)).toBeGreaterThanOrEqual(0.9);
    for (const { question, vector } of golden.offTopic) {
      expect({ question, hits: rank(index, vector!) }).toEqual({ question, hits: [] });
    }
    for (const row of result.rows) {
      expect({
        question: row.question,
        best: row.top[0]!.score >= minScoreFor(index.model),
      }).toEqual({
        question: row.question,
        best: true,
      });
    }
  });

  it('[RAG-2] a search embeds the question once and returns the closest passages above the minimum, best first, with document, section, score and link', async () => {
    const embedder = goldenEmbedder();
    const search = createDocumentSearch({ index, embedder });
    const question = golden.questions[0]!.question;

    const hits = await search.search(question, { limit: 3 });

    expect(embedder.asked).toEqual([[question]]);
    expect(hits).toHaveLength(3);
    expect(hits.map(({ score }) => score)).toEqual(
      [...hits.map(({ score }) => score)].sort((a, b) => b - a),
    );
    expect(hits[0]).toEqual(
      expect.objectContaining({
        slug: expect.any(String),
        title: expect.any(String),
        section: expect.any(String),
        text: expect.any(String),
        score: expect.any(Number),
        link: expect.stringMatching(/^https:\/\/parsec-bank\.nimni\.uk\/documents\/[a-z-]+#/),
      }),
    );
    expect(hits[0]).not.toHaveProperty('vector');
    expect(await search.search(golden.offTopic[0]!.question)).toEqual([]);
  });

  it('[RAG-2] the embedding service gets the model, the texts and the vector length, with the key as a bearer token, and its answer is put back in input order', async () => {
    const requests: { url: string; authorization: string | null; body: unknown }[] = [];
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({
        url: String(url),
        authorization: new Headers(init?.headers).get('authorization'),
        body: JSON.parse(String(init?.body)),
      });
      return new Response(
        JSON.stringify({
          object: 'list',
          model: index.model,
          data: [
            { object: 'embedding', index: 1, embedding: golden.offTopic[0]!.vector },
            { object: 'embedding', index: 0, embedding: golden.questions[0]!.vector },
          ],
          usage: { prompt_tokens: 2, total_tokens: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;
    const dir = mkdtempSync(path.join(tmpdir(), 'rag-'));
    const settings = { apiUrl: 'https://embeddings.example/v1', model: index.model, apiKey: KEY };
    const search = buildDocumentSearch(settings, { fetch, indexPath: INDEX_PATH });

    const hits = await search.search(golden.questions[0]!.question);

    expect(requests).toEqual([
      {
        url: 'https://embeddings.example/v1/embeddings',
        authorization: `Bearer ${KEY}`,
        body: {
          model: index.model,
          input: [golden.questions[0]!.question],
          dimensions: index.dimensions,
          encoding_format: 'float',
        },
      },
    ]);
    // Input 0's vector came second; the search used it, not the off-topic one.
    expect(hits.length).toBeGreaterThan(0);
    expect(search).toMatchObject({ model: index.model, passages: index.passages.length });

    // A missing index, or one built with another model, stops the start.
    expect(() => buildDocumentSearch(settings, { indexPath: path.join(dir, 'none.json') })).toThrow(
      ConfigError,
    );
    const other = path.join(dir, 'other.json');
    writeFileSync(other, JSON.stringify({ ...index, model: MODEL }));
    expect(() => buildDocumentSearch(settings, { indexPath: other })).toThrow(
      `The document index was built with ${MODEL}, but EMBEDDING_MODEL is ${index.model}`,
    );
    // An index whose model has no measured minimum score stops the start too.
    expect(() => buildDocumentSearch({ ...settings, model: MODEL }, { indexPath: other })).toThrow(
      `No minimum search score is measured for the embedding model ${MODEL}`,
    );
  });
});

describe('[RAG-2] settings', () => {
  it('[RAG-2] DOCUMENT_SEARCH=on needs EMBEDDING_MODEL and EMBEDDING_API_KEY; off, they are not read; the key is redacted in logs', () => {
    expect(problemsOf({ DOCUMENT_SEARCH: 'on' })).toEqual([
      expect.stringContaining('EMBEDDING_MODEL must be set when DOCUMENT_SEARCH=on'),
      expect.stringContaining('EMBEDDING_API_KEY must be set when DOCUMENT_SEARCH=on'),
    ]);
    expect(problemsOf({ DOCUMENT_SEARCH: 'yes' })).toEqual(['DOCUMENT_SEARCH must be on or off']);
    const insecure = problemsOf({
      DOCUMENT_SEARCH: 'on',
      EMBEDDING_MODEL: MODEL,
      EMBEDDING_API_KEY: KEY,
      EMBEDDING_API_URL: 'http://embeddings.example/v1',
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://pages.example',
    });
    expect(insecure).toContain('EMBEDDING_API_URL must use https in production');
    expect(insecure.join('')).not.toContain(KEY);

    expect(
      loadConfig(env({ EMBEDDING_MODEL: MODEL, EMBEDDING_API_KEY: KEY })).documentSearch,
    ).toBeUndefined();
    const lines: string[] = [];
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    const config = loadConfig(
      env({ DOCUMENT_SEARCH: 'on', EMBEDDING_MODEL: MODEL, EMBEDDING_API_KEY: KEY }),
    );
    logger.info({ config }, 'the configuration');

    expect(config.documentSearch).toEqual({
      apiUrl: 'https://api.openai.com/v1',
      model: MODEL,
      apiKey: KEY,
    });
    expect(lines.join('')).not.toContain(KEY);
    expect(
      (JSON.parse(lines[0]!) as { config: { documentSearch: { apiKey: string } } }).config
        .documentSearch.apiKey,
    ).toBe('[Redacted]');
  });
});
