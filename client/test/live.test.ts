import { describe, expect, it } from '@jest/globals';
import type { components } from '../../api/generated/schema';
import { arrive, lookAt, NO_ARRIVALS } from '../src/live/arrivals';
import { afterClose, afterRefusal, endsSession } from '../src/live/ending';
import { contentSecurityPolicy } from '../src/security-policy';

type Transaction = components['schemas']['Transaction'];

const received = (id: string, amount: number): Transaction => ({
  id,
  counterpartyEmail: 'ada@example.com',
  amount,
  createdAt: '2026-01-01T09:00:00.000Z',
});

const connectSources = (api: string | undefined) =>
  /connect-src ([^;]*)/.exec(contentSecurityPolicy(api))?.[1]?.split(' ');

describe('the live connection on the page (RT-3)', () => {
  it('[RT-3] a repeated announcement is not new: one entry per transfer id', () => {
    const once = arrive(NO_ARRIVALS, received('t1', 1250));
    expect(arrive(once, received('t1', 1250))).toBe(once);
    expect(once).toEqual({ items: [received('t1', 1250)], unseen: 1 });
  });

  it('[RT-3] an UNAUTHORIZED refusal or a server-closed connection ends the session; other failures retry and never sign out', () => {
    expect(afterRefusal('UNAUTHORIZED', false)).toBe('end-session');
    expect(afterClose('io server disconnect')).toBe('end-session');
    // A failure on the server's side, which the client won't retry by itself.
    expect(afterRefusal('INTERNAL_ERROR', false)).toBe('retry-later');
    // A network failure, which the client retries by itself.
    expect(afterRefusal('xhr poll error', true)).toBe('wait');
    for (const reason of ['transport close', 'transport error', 'ping timeout']) {
      expect(afterClose(reason)).toBe('wait');
    }
  });

  it('[RT-3] after a sign-out, the refusal of an attempt already on its way ends nothing', () => {
    // Signing out right after a page loads can catch the connection mid-handshake: it then goes
    // out with no token and is refused, which must not replace "You've signed out".
    expect(endsSession('end-session', false)).toBe(false);
    expect(endsSession('end-session', true)).toBe(true);
    expect(endsSession('wait', true)).toBe(false);
    expect(endsSession('retry-later', true)).toBe(false);
  });

  it("[RT-3] the page's policy lets it open the live connection to the API: wss for https, ws for http", () => {
    expect(connectSources('https://api.example.com')).toEqual([
      "'self'",
      'https://api.example.com',
      'wss://api.example.com',
    ]);
    expect(connectSources('http://localhost:3000')).toEqual([
      "'self'",
      'http://localhost:3000',
      'ws://localhost:3000',
    ]);
    // Same origin: 'self' covers the page's own address in either form.
    expect(connectSources(undefined)).toEqual(["'self'"]);
  });
});

describe('the notification list (RT-4)', () => {
  it('[RT-4] arrivals are listed newest first and counted until the list is opened', () => {
    let arrivals = arrive(NO_ARRIVALS, received('t1', 1250));
    arrivals = arrive(arrivals, received('t2', 300));
    expect(arrivals.items.map(({ id }) => id)).toEqual(['t2', 't1']);
    expect(arrivals.unseen).toBe(2);

    arrivals = lookAt(arrivals);
    expect(arrivals.unseen).toBe(0);
    expect(arrivals.items).toHaveLength(2);
    expect(lookAt(arrivals)).toBe(arrivals);

    expect(arrive(arrivals, received('t3', 50)).unseen).toBe(1);
  });
});
