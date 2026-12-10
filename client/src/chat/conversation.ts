// The chat's conversation for the visit (CB-3): what the panel shows, what goes back to the server
// with the next question, and the messages for what went wrong. Free of React for the unit tests.
import type { components } from '../../../api/generated/schema';
import type { Failure } from '../api/outcome';

type ChatMessage = components['schemas']['ChatMessage'];

/** A transfer the assistant prepared (AI-2): the user reviews and sends it on Send money. */
export type TransferDraft = { toEmail: string; amount: number };

export type ChatEntry = ChatMessage & {
  /** `streaming` while the reply comes in; `cut` when it stopped before its end. */
  state: 'done' | 'streaming' | 'cut';
  /** On a reply: the transfer it prepared, if any. */
  draft?: TransferDraft;
};

/** The contract's limits on the history a question carries (ChatRequest). */
export const HISTORY_MESSAGES = 20;
export const HISTORY_ENTRY_CHARACTERS = 2000;
/** The longest question the contract takes. */
export const QUESTION_CHARACTERS = 1000;
/** The longest question the visitor chat takes (RAG-7). */
export const DOCUMENT_QUESTION_CHARACTERS = 500;

/**
 * The earlier messages to send with the next question: the newest 20 that have text and aren't
 * still arriving, oldest first, each cut to what the contract accepts. A reply that stopped early
 * goes as far as it came.
 */
export function historyFor(entries: readonly ChatEntry[]): ChatMessage[] {
  return entries
    .filter((entry) => entry.state !== 'streaming' && entry.content.trim() !== '')
    .slice(-HISTORY_MESSAGES)
    .map(({ role, content }) => ({ role, content: content.slice(0, HISTORY_ENTRY_CHARACTERS) }));
}

/** AI-3: the stored conversation as the panel shows it; every message in it is finished. */
export function entriesFrom(messages: readonly ChatMessage[]): ChatEntry[] {
  return messages.map(({ role, content }) => ({ role, content, state: 'done' }));
}

export const CHAT_UNAVAILABLE_MESSAGE =
  "The chat isn't available right now. Try again in a moment.";

/** The message for a question the server didn't answer (an ended session is handled apart). */
export function chatFailureMessage(failure: Failure): string {
  if (failure.kind === 'network') {
    return "We couldn't reach the bank. Check your connection and try again.";
  }
  if (failure.code === 'RATE_LIMITED') {
    if (failure.retryAfter === null) return "You've sent a lot of messages. Try again later.";
    const minutes = Math.ceil(failure.retryAfter / 60);
    return `You've sent a lot of messages. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
  }
  if (failure.code === 'CHAT_UNAVAILABLE') return CHAT_UNAVAILABLE_MESSAGE;
  return 'Something went wrong on our side. Try again in a moment.';
}
