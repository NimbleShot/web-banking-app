import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useChat } from '../chat/chat';
import { draftState } from '../chat/draft';
import { documentLinks } from '../documents/markdown';
import { formatBalance } from '../format';
import { DOCUMENT_QUESTION_CHARACTERS, QUESTION_CHARACTERS } from '../chat/conversation';
import { GlassCard } from './GlassCard';
import { ChatIcon, SendIcon } from './icons';

/** A reply's words, with each document page it names as a link that opens in a new tab (RAG-6). */
function ReplyText({ text }: { text: string }) {
  return documentLinks(text).map((part, i) =>
    part.kind === 'link' ? (
      <Link key={i} to={part.path} target="_blank" rel="noopener" className="chat-doc-link">
        {part.text}
      </Link>
    ) : (
      part.text
    ),
  );
}

/** What the panel says before the first question, by whose chat it is. */
const HINTS = {
  assistant:
    'Ask about sending money, the emailed passcode, a forgotten password or keeping your account safe.',
  documents:
    "Ask about Parsec Bank's fees, transfers, security, privacy or support. I answer from the bank's public documents, with links, and can't see any account.",
} as const;

/**
 * CB-3: the help chat, a button at the bottom right that opens a panel. The conversation is the
 * visit's (ChatProvider, or VisitorChatProvider for someone not signed in, RAG-7); the panel only
 * shows it and takes questions.
 */
export function ChatPanel({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const chat = useChat();
  const navigate = useNavigate();
  const [open, setOpen] = useState(initiallyOpen);
  const [draft, setDraft] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLOListElement>(null);
  const titleId = useId();
  const panelId = useId();
  const boxId = useId();
  const entries = chat?.entries;

  // Escape closes the panel and gives the focus back to its button, when the focus is in the
  // chat: an Escape meant for the bell's list leaves the chat as it is.
  useEffect(() => {
    if (!open) return;
    box.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // The newest words stay in view as the reply comes in.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, open]);

  if (!chat) return null;
  const { busy, notice, ask } = chat;
  const question = draft.trim();

  async function send(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (busy || question === '') return;
    setDraft('');
    // A question the server didn't take comes back to the box, unless something was typed since.
    if ((await ask(question)) === 'refused') setDraft((now) => (now === '' ? question : now));
  }

  // Enter sends; Shift+Enter starts a new line.
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing)
      void send(event);
  }

  return (
    <div ref={root} className="chat">
      {open && (
        <div id={panelId} className="chat-panel">
          <GlassCard className="chat-card" labelledBy={titleId}>
            <div className="chat-head">
              <h2 id={titleId} className="tx-title">
                Help chat
              </h2>
              {chat.entries.length > 0 && (
                <button
                  type="button"
                  className="chat-start-over"
                  disabled={busy}
                  onClick={() => void chat.startOver()}
                >
                  Start over
                </button>
              )}
            </div>
            <ol ref={log} className="chat-log" aria-live="polite" aria-busy={busy}>
              {chat.entries.length === 0 && <li className="chat-hint">{HINTS[chat.kind]}</li>}
              {chat.entries.map((entry, index) => (
                <li
                  // Entries are only ever added at the end, so the position is a stable key.
                  key={index}
                  className={`chat-message chat-${entry.role}`}
                  data-state={entry.state}
                >
                  <span className="sr-only">{entry.role === 'user' ? 'You: ' : 'Chat: '}</span>
                  {entry.role === 'assistant' ? <ReplyText text={entry.content} /> : entry.content}
                  {entry.state === 'streaming' && (
                    <span className="chat-caret" aria-hidden="true" />
                  )}
                  {entry.draft && (
                    <button
                      type="button"
                      className="chat-draft"
                      onClick={() => {
                        setOpen(false);
                        void navigate('/transfer', { state: draftState(entry.draft!) });
                      }}
                    >
                      Review on Send money: ₪{formatBalance(entry.draft.amount)} to{' '}
                      {entry.draft.toEmail}
                    </button>
                  )}
                </li>
              ))}
            </ol>
            {notice && (
              <p className="chat-notice" role="alert">
                {notice}
              </p>
            )}
            <form className="chat-form" onSubmit={(event) => void send(event)}>
              <label htmlFor={boxId} className="sr-only">
                Your question
              </label>
              <textarea
                id={boxId}
                ref={box}
                className="input chat-input"
                rows={2}
                maxLength={
                  chat.kind === 'documents' ? DOCUMENT_QUESTION_CHARACTERS : QUESTION_CHARACTERS
                }
                placeholder="Ask a question"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
              />
              <button
                type="submit"
                className="button-primary chat-send"
                disabled={busy || question === ''}
                aria-label="Send"
              >
                <SendIcon />
              </button>
            </form>
          </GlassCard>
        </div>
      )}
      <button
        ref={toggle}
        type="button"
        className="chat-toggle"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="Help chat"
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <ChatIcon />
      </button>
    </div>
  );
}
