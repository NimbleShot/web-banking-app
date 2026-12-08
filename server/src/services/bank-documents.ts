// The bank's public documents (RAG-1, docs/decisions/0021): Markdown files in documents/ at the
// repository root, each with a small front matter (title, slug, updated), a "# " title, the
// fictional-bank notice and "## " sections. documents/facts.md is the sheet they are drafted
// from, not a document.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const DOCUMENTS_DIR = path.resolve(__dirname, '..', '..', '..', 'documents');

/** The web app, whose `/documents/<slug>` pages show the documents (docs/decisions/0022). */
export const SITE_URL = 'https://parsec-bank.nimni.uk';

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

/**
 * A section heading's anchor on its page: lower case, punctuation dropped, spaces to hyphens. The
 * web app gives each heading the same id (client/src/documents/markdown.ts).
 */
export function sectionAnchor(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .replace(/ /g, '-');
}

/** A document's page in the web app, or one of its sections by heading, as a path. */
export function documentPath(slug: string, heading?: string): string {
  const page = `/documents/${slug}`;
  return heading ? `${page}#${sectionAnchor(heading)}` : page;
}

/** The same, as a full address, for readers outside the web app. */
export function documentLink(slug: string, heading?: string): string {
  return `${SITE_URL}${documentPath(slug, heading)}`;
}
