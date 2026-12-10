import { type ReactNode, useCallback, useRef, useState } from 'react';
import { api, attempt } from '../api/client';
import { type ChatEntry, chatFailureMessage } from './conversation';
import { ChatContext } from './chat';

/**
 * RAG-7: the chat for someone who isn't signed in. It asks the public documents only, one
 * question at a time with no history (docs/decisions/0023), sends no token, and keeps the
 * conversation in the page: a reload or Start over empties it.
 */
export function VisitorChatProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inFlight = useRef(false);

  const ask = useCallback(async (question: string): Promise<'sent' | 'refused'> => {
    if (inFlight.current) return 'refused';
    inFlight.current = true;
    setEntries((now) => [
      ...now,
      { role: 'user', content: question, state: 'done' },
      { role: 'assistant', content: '', state: 'streaming' },
    ]);
    setNotice(null);
    setBusy(true);
    try {
      const answer = await attempt(() =>
        api.POST('/api/v1/documents/questions', { body: { question } }),
      );
      if (!answer.ok) {
        // Not answered: the question goes back to the box.
        setEntries((now) => now.slice(0, -2));
        setNotice(chatFailureMessage(answer.failure));
        return 'refused';
      }
      setEntries((now) => [
        ...now.slice(0, -1),
        { role: 'assistant', content: answer.data.answer, state: 'done' },
      ]);
      return 'sent';
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const startOver = useCallback(async () => {
    if (inFlight.current) return;
    setEntries([]);
    setNotice(null);
  }, []);

  return (
    <ChatContext.Provider value={{ kind: 'documents', entries, busy, notice, ask, startOver }}>
      {children}
    </ChatContext.Provider>
  );
}
