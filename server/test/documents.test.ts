// RAG-1: the bank's public documents. Their shape, and that none states a number or an address
// the fact sheet doesn't (docs/decisions/0021). Reads the committed files; nothing is drafted here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { CATALOG, NOTICE } from '../scripts/draft-documents';
import { DOCUMENTS_DIR, documentLink, readDocuments } from '../src/services/bank-documents';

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

  it('[RAG-1] a source link points at the document, and at a section by its heading', () => {
    expect(documentLink('fee-schedule')).toBe(
      'https://github.com/NimbleShot/web-banking-app/blob/main/documents/fee-schedule.md',
    );
    expect(documentLink('fee-schedule', '2. Services and their fees')).toBe(
      'https://github.com/NimbleShot/web-banking-app/blob/main/documents/fee-schedule.md#2-services-and-their-fees',
    );
  });
});
