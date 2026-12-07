// The bank's public documents, read from documents/ at the repository root when the app is built
// (RAG-6). Imported only by the documents screen, which loads on its own, so the other screens
// don't download them. documents/facts.md is the sheet they are drafted from, not a document.
import { type BankDocument, parseDocument } from './markdown';

const files = import.meta.glob<string>(
  ['../../../documents/*.md', '!../../../documents/facts.md'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

/** Every document, by title. */
export const DOCUMENTS: readonly BankDocument[] = Object.values(files)
  .map(parseDocument)
  .sort((a, b) => a.title.localeCompare(b.title));
