// The signed-in visit's live connection (docs/decisions/0018), shared by the header's notification
// icon and the dashboard. LiveConnection owns it; screens read it with useLive.
import { createContext, useContext } from 'react';
import type { components } from '../../../api/generated/schema';
import type { Arrivals } from './arrivals';

type Transaction = components['schemas']['Transaction'];

/** The events the server sends, as the contract's `x-socket-events` names them. */
export type ServerToClientEvents = {
  transferReceived: (transaction: Transaction) => void;
};

export type LiveListener = {
  /**
   * The connection is up, after the first connect or a reconnect. Nothing is announced while it
   * is down, so a screen reloads what it shows.
   */
  connected?: () => void;
  /** A transfer this visit hasn't heard of yet arrived (repeated announcements never get here). */
  arrived?: (transaction: Transaction) => void;
};

export type Live = {
  connected: boolean;
  arrivals: Arrivals;
  /** The notification list was opened: nothing in it is new any more. */
  lookAtArrivals: () => void;
  /** Adds a listener; the returned function removes it. */
  listen: (listener: LiveListener) => () => void;
};

export const LiveContext = createContext<Live | null>(null);

/** The visit's live connection, or null outside the signed-in frame. */
export function useLive(): Live | null {
  return useContext(LiveContext);
}
