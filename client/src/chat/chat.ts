// The visit's help chat (CB-3, docs/decisions/0019), shared by the panel. ChatProvider owns it;
// the panel reads it with useChat.
import { createContext, useContext } from 'react';
import type { ChatEntry } from './conversation';

export type Chat = {
  /** Whose chat: the signed-in assistant, or the public documents' (for visitors, RAG-7). */
  kind: 'assistant' | 'documents';
  entries: readonly ChatEntry[];
  /** A reply is on its way: no new question until it ends. */
  busy: boolean;
  /** What went wrong with the last question, until the next one. */
  notice: string | null;
  /** Sends a question; `refused` when the server didn't take it, so the panel can give it back. */
  ask: (question: string) => Promise<'sent' | 'refused'>;
  /** AI-3: forgets the conversation, on the server too where it is kept. */
  startOver: () => Promise<void>;
};

export const ChatContext = createContext<Chat | null>(null);

/** The visit's help chat, or null where the page has none. */
export function useChat(): Chat | null {
  return useContext(ChatContext);
}
