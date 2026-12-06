// The bank's public documents (RAG-1, docs/decisions/0021): Markdown files in documents/ at the
// repository root, each with a small front matter (title, slug, updated), a "# " title, the
// fictional-bank notice and "## " sections. documents/facts.md is the sheet they are drafted
// from, not a document.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const DOCUMENTS_DIR = path.resolve(__dirname, '..', '..', '..', 'documents');

/** The repository's own rendering of a document, which answers link to. */
export const DOCUMENTS_WEB_URL =
  'https://github.com/NimbleShot/web-banking-app/blob/main/documents';

export type BankDocument = {
  slug: string;
  title: string;
  updated: string;
  /** Everything after the front matter: the title, the notice and the sections. */
  text: string;
};

/** A document's front matter and text; throws on a file that has no front matter. */
export function parseDocument(file: string, source: string): BankDocument {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (!match) throw new Error(`${file}: no front matter`);
  const fields = new Map(
    match[1]!.split('\n').map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()] as const;
    }),
  );
  const field = (name: string): string => {
    const value = fields.get(name);
    if (!value) throw new Error(`${file}: front matter has no ${name}`);
    return value;
  };
  return {
    slug: field('slug'),
    title: field('title'),
    updated: field('updated'),
    text: source.slice(match[0].length).trim(),
  };
}

/** Every document in `dir`, by slug. */
export function readDocuments(dir = DOCUMENTS_DIR): BankDocument[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md') && name !== 'facts.md')
    .sort()
    .map((name) => parseDocument(name, readFileSync(path.join(dir, name), 'utf8')));
}

/** A link to a document, or to one of its sections by heading. */
export function documentLink(slug: string, heading?: string): string {
  const url = `${DOCUMENTS_WEB_URL}/${slug}.md`;
  if (!heading) return url;
  // GitHub's anchors: lower case, punctuation dropped, spaces to hyphens.
  const anchor = heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .replace(/ /g, '-');
  return `${url}#${anchor}`;
}
