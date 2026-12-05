import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api, attempt } from '../api/client';
import { authHeaders } from '../auth/session';
import { useSessionEnd } from '../auth/useSessionEnd';
import {
  CHAT_UNAVAILABLE_MESSAGE,
  type ChatEntry,
  chatFailureMessage,
  historyFor,
} from './conversation';
import { ChatContext } from './chat';
import { readEvents } from './stream';

/** The reply being written: the last entry, with `change` applied. */
const updateReply = (entries: ChatEntry[], change: (reply: ChatEntry) => ChatEntry) =>
  entries.map((entry, index) => (index === entries.length - 1 ? change(entry) : entry));

/**
 * CB-3: the visit's conversation, held by the signed-in frame so it stays while the user moves
 * between the dashboard and send money. It lives in memory only: a reload or sign-out empties it.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const endIfExpired = useSessionEnd();
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Read when a question is sent, so the history is the conversation as it is at that moment.
  const latest = useRef<ChatEntry[]>([]);
  const inFlight = useRef<AbortController | null>(null);

  const change = useCallback((next: (entries: ChatEntry[]) => ChatEntry[]) => {
    latest.current = next(latest.current);
    setEntries(latest.current);
  }, []);

  // Leaving the signed-in frame (sign-out, an ended session) stops a reply nobody will read.
  useEffect(() => () => inFlight.current?.abort(), []);

  const ask = useCallback(
    async (question: string): Promise<'sent' | 'refused'> => {
      if (inFlight.current) return 'refused';
      const controller = new AbortController();
      inFlight.current = controller;
      const history = historyFor(latest.current);
      change((now) => [
        ...now,
        { role: 'user', content: question, state: 'done' },
        { role: 'assistant', content: '', state: 'streaming' },
      ]);
      setNotice(null);
      setBusy(true);
      try {
        const answer = await attempt(() =>
          api.POST('/api/v1/chat', {
            body: { message: question, history },
            headers: authHeaders(),
            parseAs: 'stream',
            signal: controller.signal,
          }),
        );
        if (controller.signal.aborted) return 'refused';
        if (!answer.ok || !answer.data) {
          // Not taken: the question goes back to the box, unless the session has ended.
          change((now) => now.slice(0, -2));
          if (answer.ok) setNotice(CHAT_UNAVAILABLE_MESSAGE);
          else if (!endIfExpired(answer.failure)) setNotice(chatFailureMessage(answer.failure));
          return 'refused';
        }
        let ended = false;
        try {
          for await (const event of readEvents(answer.data)) {
            if (event.type === 'delta') {
              change((now) =>
                updateReply(now, (reply) => ({ ...reply, content: reply.content + event.text })),
              );
            } else if (event.type === 'transfer-draft') {
              const draft = { toEmail: event.toEmail, amount: event.amount };
              change((now) => updateReply(now, (reply) => ({ ...reply, draft })));
            } else {
              ended = event.type === 'done';
              break;
            }
          }
        } catch {
          // The connection dropped mid-reply: what came stays, marked as cut.
        }
        if (controller.signal.aborted) return 'sent';
        change((now) => updateReply(now, (reply) => ({ ...reply, state: ended ? 'done' : 'cut' })));
        if (!ended) setNotice(CHAT_UNAVAILABLE_MESSAGE);
        return 'sent';
      } finally {
        if (inFlight.current === controller) inFlight.current = null;
        setBusy(false);
      }
    },
    [change, endIfExpired],
  );

  return (
    <ChatContext.Provider value={{ entries, busy, notice, ask }}>{children}</ChatContext.Provider>
  );
}
