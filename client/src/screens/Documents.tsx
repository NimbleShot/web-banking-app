// /documents and /documents/:slug (RAG-6, docs/decisions/0022): the bank's public documents,
// without sign-in. The page is built from the parsed blocks: no HTML from the text.
import { Fragment, useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { GlassCard } from '../components/GlassCard';
import { Page } from '../components/Page';
import { DOCUMENTS } from '../documents/library';
import { type Block, parseInline } from '../documents/markdown';
import { SiteChat } from '../chat/SiteChat';

/** The id a `#fragment` names; a malformed escape (`#100%`) is taken as written, not a crash. */
function fragmentId(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
}

function Words({ text }: { text: string }) {
  return parseInline(text).map((part, i) => {
    if (part.kind === 'bold') return <strong key={i}>{part.text}</strong>;
    if (part.kind === 'italic') return <em key={i}>{part.text}</em>;
    if (part.kind === 'code') return <code key={i}>{part.text}</code>;
    return <Fragment key={i}>{part.text}</Fragment>;
  });
}

function DocumentBlock({ block }: { block: Block }) {
  switch (block.kind) {
    case 'heading': {
      // The document's own title is the card's heading; its sections come after.
      const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4';
      return (
        <Tag id={block.id} className={`doc-heading doc-heading-${block.level}`}>
          <Words text={block.text} />
        </Tag>
      );
    }
    case 'paragraph':
      return (
        <p>
          <Words text={block.text} />
        </p>
      );
    case 'quote':
      return (
        <blockquote className="doc-quote">
          <Words text={block.text} />
        </blockquote>
      );
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List>
          {block.items.map((item, i) => (
            <li key={i}>
              <Words text={item} />
            </li>
          ))}
        </List>
      );
    }
  }
}

function DocumentList() {
  return (
    <ul className="doc-list">
      {DOCUMENTS.map(({ slug, title }) => (
        <li key={slug}>
          <Link to={`/documents/${slug}`}>{title}</Link>
        </li>
      ))}
    </ul>
  );
}

/** RAG-6: the documents, with the site's chat. */
export function Documents() {
  return (
    <SiteChat>
      <DocumentsPage />
    </SiteChat>
  );
}

function DocumentsPage() {
  const { slug } = useParams();
  const { hash } = useLocation();
  const shown = slug === undefined ? undefined : DOCUMENTS.find((d) => d.slug === slug);

  // A link to a section opens the page at its heading, once the document is on the page.
  useEffect(() => {
    const target = hash ? document.getElementById(fragmentId(hash)) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [slug, hash]);

  if (!shown) {
    return (
      <Page title="Documents" label="PUBLIC DOCUMENTS" contentClassName="doc-content">
        <GlassCard className="doc-card" labelledBy="doc-title">
          <h1 id="doc-title" className="card-title">
            {slug === undefined ? 'Bank documents' : 'Document not found'}
          </h1>
          <p className="card-lead">
            {slug === undefined
              ? 'The terms, policies and guides of Parsec Bank, a fictional bank. No sign-in needed.'
              : 'There is no document at this address. These are the documents:'}
          </p>
          <DocumentList />
        </GlassCard>
      </Page>
    );
  }

  const [first, ...rest] = shown.blocks;
  const body = first?.kind === 'heading' && first.level === 1 ? rest : shown.blocks;
  return (
    <Page title={shown.title} label="PUBLIC DOCUMENTS" contentClassName="doc-content">
      <GlassCard className="doc-card" labelledBy="doc-title">
        <nav className="doc-back">
          <Link to="/documents">All documents</Link>
        </nav>
        <h1 id="doc-title" className="card-title">
          {shown.title}
        </h1>
        <p className="doc-updated">Updated {shown.updated}</p>
        <div className="doc-body">
          {body.map((block, i) => (
            <DocumentBlock key={i} block={block} />
          ))}
        </div>
      </GlassCard>
    </Page>
  );
}
