// RAG-1: the bank's public documents. Their shape, and that none states a number or an address
// the fact sheet doesn't (docs/decisions/0021). Reads the committed files; nothing is drafted here.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { CATALOG, NOTICE } from '../scripts/draft-documents';
import { parseDocument as parseShown, parseInline } from '../../client/src/documents/markdown';
import {
  DOCUMENTS_DIR,
  documentLink,
  documentPath,
  readDocuments,
} from '../src/services/bank-documents';
import { type DocumentIndex, INDEX_PATH } from '../src/services/document-search';

const documents = readDocuments();
const facts = readFileSync(path.join(DOCUMENTS_DIR, 'facts.md'), 'utf8');

/** Numbers as written, thousands separators dropped: "1,000" and "1000" are the same fact. */
const numbersIn = (text: string): string[] =>
  [...text.matchAll(/(?<![\w.])\d[\d,]*(?:\.\d+)?(?!\w)/g)].map(([n]) => n.replace(/,/g, ''));
const addressesIn = (text: string): string[] =>
  [...text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s`)>\]]+/g)].map(([a]) =>
    a.replace(/\.$/, ''),
  );

describe('[RAG-1] the public documents', () => {
  it('[RAG-1] about 20 documents, one per catalog entry, each with front matter, title, notice and sections', () => {
    expect(documents.map(({ slug }) => slug).sort()).toEqual(
      CATALOG.map(({ slug }) => slug).sort(),
    );
    expect(documents.length).toBeGreaterThanOrEqual(18);
    for (const document of documents) {
      const entry = CATALOG.find(({ slug }) => slug === document.slug)!;
      expect(document.title).toBe(entry.title);
      expect(document.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(document.text.startsWith(`# ${document.title}\n\n${NOTICE}\n\n## `)).toBe(true);
      expect(document.text.match(/^## /gm)?.length ?? 0).toBeGreaterThanOrEqual(4);
      expect(document.text.match(/^# /gm)).toHaveLength(1);
    }
  });

  it('[RAG-1] no document states a number, email or web address the fact sheet does not', () => {
    const known = new Set([...numbersIn(facts), ...addressesIn(facts)]);
    const unknown: string[] = [];
    for (const { slug, text } of documents) {
      for (const raw of text.split('\n')) {
        // A list item's or a heading's own number, and "section 3", aren't facts.
        const line = raw
          .replace(/^(#+ )?\d+(\.\d+)*\.\s/, '')
          .replace(/\bsections? \d+(\.\d+)*/gi, '');
        for (const found of [...numbersIn(line), ...addressesIn(line)]) {
          if (!known.has(found)) unknown.push(`${slug}: ${found} in "${raw.trim().slice(0, 80)}"`);
        }
      }
    }
    expect(unknown).toEqual([]);
  });

  it("[RAG-1] a source link points at the document's page on the site, and at a section by its heading", () => {
    expect(documentLink('fee-schedule')).toBe(
      'https://parsec-bank.nimni.uk/documents/fee-schedule',
    );
    expect(documentLink('fee-schedule', '2. Services and their fees')).toBe(
      'https://parsec-bank.nimni.uk/documents/fee-schedule#2-services-and-their-fees',
    );
  });
});

describe('[RAG-6] the web app shows the documents', () => {
  // The page's own reader (client/src/documents/markdown.ts), run on every committed document.
  const shown = readdirSync(DOCUMENTS_DIR)
    .filter((name) => name.endsWith('.md') && name !== 'facts.md')
    .map((name) => parseShown(readFileSync(path.join(DOCUMENTS_DIR, name), 'utf8')));

  it('[RAG-6] the page reads every document whole: its front matter, and no Markdown mark left in the words', () => {
    expect(shown.map(({ slug }) => slug).sort()).toEqual(documents.map(({ slug }) => slug).sort());
    const left: string[] = [];
    for (const { slug, blocks } of shown) {
      for (const block of blocks) {
        const lines = block.kind === 'list' ? block.items : [block.text];
        for (const line of lines) {
          for (const part of parseInline(line)) {
            if (part.kind === 'text' && /\*|`|^#|^- |^> /.test(part.text)) {
              left.push(`${slug}: ${part.text.slice(0, 60)}`);
            }
          }
        }
      }
    }
    expect(left).toEqual([]);
  });

  it("[RAG-6] every section link the search gives reaches a heading on its document's page", () => {
    const ids = new Map(
      shown.map(({ slug, blocks }) => [
        slug,
        new Set(blocks.flatMap((block) => (block.kind === 'heading' ? [block.id] : []))),
      ]),
    );
    const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8')) as DocumentIndex;
    const missing = index.passages.flatMap(({ slug, section }) => {
      const [page, anchor] = documentPath(slug, section).split('#');
      return page === `/documents/${slug}` && ids.get(slug)?.has(anchor!)
        ? []
        : [`${slug} › ${section}`];
    });
    expect(missing).toEqual([]);
  });
});
