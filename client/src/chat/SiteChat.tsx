import { type ReactNode, useCallback, useState } from 'react';
import type { Failure } from '../api/client';
import { clearToken, readToken } from '../auth/session';
import { ChatPanel } from '../components/ChatPanel';
import { ChatProvider } from './ChatProvider';
import { VisitorChatProvider } from './VisitorChatProvider';

/**
 * The chat of the pages anyone may open (sign-in, the documents; RAG-7): the signed-in assistant
 * while there is a session, otherwise the visitor's chat, which asks the public documents only.
 * A session that ends here falls back to the visitor's chat, without leaving the page.
 */
export function SiteChat({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState(() => readToken() !== null);
  const endSession = useCallback((failure: Failure): boolean => {
    if (failure.kind !== 'problem' || failure.status !== 401 || failure.code !== 'UNAUTHORIZED')
      return false;
    clearToken();
    setSignedIn(false);
    return true;
  }, []);

  if (!signedIn) {
    return (
      <VisitorChatProvider>
        {children}
        <ChatPanel />
      </VisitorChatProvider>
    );
  }
  return (
    <ChatProvider onSessionEnd={endSession}>
      {children}
      <ChatPanel />
    </ChatProvider>
  );
}
