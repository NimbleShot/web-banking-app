import { type ReactNode, useCallback, useState } from 'react';
import type { Failure } from '../api/client';
import { clearToken, readToken } from '../auth/session';
import { clearSignUpDraft } from '../auth/signUpDraft';
import { ChatPanel } from '../components/ChatPanel';
import { forgetSent } from '../motion/justSent';
import { ChatProvider } from './ChatProvider';
import { VisitorChatProvider } from './VisitorChatProvider';

export const SESSION_ENDED_NOTICE =
  'Your session ended, so this chat now answers from the public documents only. Ask again, or sign in for your account.';

/**
 * The chat of the pages anyone may open (sign-in, the documents; RAG-7): the signed-in assistant
 * while there is a session, otherwise the visitor's chat, which asks the public documents only.
 * A session that ends here switches the chat, open and with a notice, and leaves the page as it
 * is: the page sits outside the switch, so it never re-renders from scratch.
 */
export function SiteChat({ children }: { children: ReactNode }) {
  // The session this chat was opened with: a late answer to it must not end a newer one.
  const [token] = useState(readToken);
  const [ended, setEnded] = useState(false);
  const endSession = useCallback(
    (failure: Failure): boolean => {
      if (failure.kind !== 'problem' || failure.status !== 401 || failure.code !== 'UNAUTHORIZED')
        return false;
      if (readToken() === token) {
        clearToken();
        clearSignUpDraft();
        forgetSent();
      }
      setEnded(true);
      return true;
    },
    [token],
  );

  return (
    <>
      {children}
      {token !== null && !ended ? (
        <ChatProvider onSessionEnd={endSession}>
          <ChatPanel />
        </ChatProvider>
      ) : (
        <VisitorChatProvider {...(ended && { initialNotice: SESSION_ENDED_NOTICE })}>
          <ChatPanel initiallyOpen={ended} />
        </VisitorChatProvider>
      )}
    </>
  );
}
