import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, type Failure } from '../api/client';
import { readToken } from '../auth/session';
import { useSessionEnd } from '../auth/useSessionEnd';
import { arrive, lookAt, NO_ARRIVALS } from './arrivals';
import { afterClose, afterRefusal, endsSession } from './ending';
import { type LiveListener, LiveContext, type ServerToClientEvents } from './live';

/** How long the page waits before trying again after a refusal the client won't retry. */
const RETRY_MS = 5000;

/** A refused or closed connection ends the session as an UNAUTHORIZED answer does (ADR-0015). */
const SESSION_ENDED: Failure = {
  kind: 'problem',
  status: 401,
  code: 'UNAUTHORIZED',
  fields: {},
  retryAfter: null,
};

/**
 * One live connection per signed-in visit, held by the signed-in frame so it stays open while the
 * user moves between the dashboard and send money, and closes when they leave it (sign-out, an
 * ended session). It keeps the visit's arrivals and tells the screens what happened.
 */
export function LiveConnection({ children }: { children: ReactNode }) {
  const endIfExpired = useSessionEnd();
  const endSession = useRef(() => endIfExpired(SESSION_ENDED));
  const [connected, setConnected] = useState(false);
  const [arrivals, setArrivals] = useState(NO_ARRIVALS);
  // The same list as the state, read synchronously, so a repeat is dropped before anyone hears it.
  const latest = useRef(NO_ARRIVALS);
  const listeners = useRef(new Set<LiveListener>());

  useEffect(() => {
    endSession.current = () => endIfExpired(SESSION_ENDED);
  }, [endIfExpired]);

  useEffect(() => {
    // The token goes in the handshake, never the URL, and is read at every attempt.
    const socket: Socket<ServerToClientEvents> = io(API_URL || undefined, {
      auth: (send) => send({ token: readToken() ?? '' }),
    });
    let retry: number | undefined;
    const holdsToken = () => readToken() !== null;
    const tell = (call: (listener: LiveListener) => void) => listeners.current.forEach(call);

    socket.on('connect', () => {
      setConnected(true);
      tell((listener) => listener.connected?.());
    });
    socket.on('transferReceived', (transaction) => {
      const next = arrive(latest.current, transaction);
      if (next === latest.current) return;
      latest.current = next;
      setArrivals(next);
      tell((listener) => listener.arrived?.(transaction));
    });
    socket.on('connect_error', (error) => {
      setConnected(false);
      const next = afterRefusal(error.message, socket.active);
      if (endsSession(next, holdsToken())) endSession.current();
      else if (next === 'retry-later') retry = window.setTimeout(() => socket.connect(), RETRY_MS);
    });
    socket.on('disconnect', (reason) => {
      setConnected(false);
      if (endsSession(afterClose(reason), holdsToken())) endSession.current();
    });

    return () => {
      window.clearTimeout(retry);
      // Listeners first, so closing it here is never read as the server ending the session.
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  const lookAtArrivals = useCallback(() => {
    latest.current = lookAt(latest.current);
    setArrivals(latest.current);
  }, []);

  const listen = useCallback((listener: LiveListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const live = useMemo(
    () => ({ connected, arrivals, lookAtArrivals, listen }),
    [connected, arrivals, lookAtArrivals, listen],
  );
  return <LiveContext value={live}>{children}</LiveContext>;
}
