// The bank's public documents as data the page can show (RAG-6, docs/decisions/0022). Only the
// Markdown the documents use is read: front matter, "#" to "###" headings, paragraphs, "-" and
// "1." lists, "> " quotes, and **bold**, *italic* and `code` inside them. The page builds its
// elements from this, never HTML from the text, so nothing in a document can run as code.

export type Inline = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string };

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string; id: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'quote'; text: string };

export type BankDocument = { slug: string; title: string; updated: string; blocks: Block[] };

/**
 * A heading's anchor: lower case, punctuation dropped, spaces to hyphens. The server builds its
 * section links the same way (server/src/services/bank-documents.ts, sectionAnchor).
 */
export function sectionAnchor(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .replace(/ /g, '-');
}

const HEADING = /^(#{1,3}) (.+)$/;
const BULLET = /^- (.*)$/;
const NUMBERED = /^\d+\. (.*)$/;
const QUOTE = /^> ?(.*)$/;

/** The blocks of a document's body, in order. */
export function parseBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd();
    const last = blocks.at(-1);
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    const quote = QUOTE.exec(line);
    if (!line.trim()) {
      endParagraph();
    } else if (heading) {
      endParagraph();
      const text = heading[2]!.trim();
      const level = heading[1]!.length as 1 | 2 | 3;
      blocks.push({ kind: 'heading', level, text, id: sectionAnchor(text) });
    } else if (bullet || numbered) {
      endParagraph();
      const ordered = Boolean(numbered);
      const item = (bullet ?? numbered)![1]!;
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item);
      else blocks.push({ kind: 'list', ordered, items: [item] });
    } else if (quote) {
      endParagraph();
      if (last?.kind === 'quote') last.text = `${last.text} ${quote[1]!}`.trim();
      else blocks.push({ kind: 'quote', text: quote[1]! });
    } else if (/^\s/.test(line) && last?.kind === 'list' && paragraph.length === 0) {
      // An indented line goes on with the list's last item.
      last.items[last.items.length - 1] += ` ${line.trim()}`;
    } else {
      paragraph.push(line.trim());
    }
  }
  endParagraph();
  return blocks;
}

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\*([^*\s](?:[^*]*[^*\s])?)\*/g;

/** A line's words, split where the emphasis and code marks are. */
export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) parts.push({ kind: 'text', text: text.slice(at, match.index) });
    if (match[1] !== undefined) parts.push({ kind: 'bold', text: match[1] });
    else if (match[2] !== undefined) parts.push({ kind: 'code', text: match[2] });
    else parts.push({ kind: 'italic', text: match[3]! });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}

/** A document file: its front matter (title, slug, updated), then its body. */
export function parseDocument(source: string): BankDocument {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (!match) throw new Error('A document needs its front matter');
  const fields = new Map(
    match[1]!.split('\n').map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
    }),
  );
  const field = (name: string) => {
    const value = fields.get(name);
    if (!value) throw new Error(`A document's front matter needs ${name}`);
    return value;
  };
  return {
    slug: field('slug'),
    title: field('title'),
    updated: field('updated'),
    blocks: parseBlocks(source.slice(match[0].length)),
  };
}

export type Segment = { kind: 'text'; text: string } | { kind: 'link'; path: string; text: string };

// A page's path, alone or after the site's address (which the link drops, to stay in the app).
const DOCUMENT_PATH = /(?:https?:\/\/[a-z0-9.-]+)?(\/documents\/[a-z0-9-]+(?:#[\p{L}\p{N}-]+)?)/gu;

/** A chat reply split where it names a document page, so each one can be a link. */
export function documentLinks(text: string): Segment[] {
  const parts: Segment[] = [];
  let at = 0;
  for (const match of text.matchAll(DOCUMENT_PATH)) {
    if (match.index > at) parts.push({ kind: 'text', text: text.slice(at, match.index) });
    parts.push({ kind: 'link', path: match[1]!, text: match[0] });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}
