// What the page does when its live connection is refused or closed (RT-3, docs/decisions/0018).
// The server refuses a handshake with `UNAUTHORIZED` and closes a connection only when its token
// expires: both mean the session ended, as an UNAUTHORIZED answer does (docs/decisions/0015).

export type LiveNext =
  /** Sign out with the session-ended notice. */
  | 'end-session'
  /** The client will try again by itself. */
  | 'wait'
  /** The client won't try again by itself: the page does, after a pause. */
  | 'retry-later';

/** After a refused attempt. `retrying`: the client tries again by itself (socket.active). */
export function afterRefusal(message: string, retrying: boolean): LiveNext {
  if (message === 'UNAUTHORIZED') return 'end-session';
  return retrying ? 'wait' : 'retry-later';
}

/** After the connection closed, by its reason. Any other close is retried by the client. */
export function afterClose(reason: string): LiveNext {
  return reason === 'io server disconnect' ? 'end-session' : 'wait';
}

/**
 * Whether `next` ends the session the page holds. After a sign-out it holds none: an attempt
 * already on its way went out without a token and was refused for that, which must not replace
 * the sign-out's notice with the session-ended one.
 */
export function endsSession(next: LiveNext, holdsToken: boolean): boolean {
  return next === 'end-session' && holdsToken;
}
