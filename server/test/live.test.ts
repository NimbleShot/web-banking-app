// The live connection (docs/decisions/0018, the contract's x-socket-events): how it signs in and
// when it ends (RT-1), and who hears a transfer (RT-2). Real Socket.IO clients against a server on a loopback port.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { components } from '../../api/generated/schema';
import { createLogger } from '../src/logger';
import { ACCESS_TOKEN_TTL_SECONDS } from '../src/services/tokens';
import {
  claimsFor,
  handMadeToken,
  hmacSigner,
  storedUserWithToken,
  tokenFor,
} from './support/auth';
import { account, send } from './support/transfers';
import {
  connected,
  disconnectReason,
  heard,
  type LiveApp,
  nextTransfer,
  nextTransfers,
  refusalOf,
  startLiveApp,
} from './support/live';

type Transaction = components['schemas']['Transaction'];

const A = 'ada@example.com';
const B = 'bob@example.com';
const C = 'carol@example.com';

/** An event body for the notifier, as the transfer route will build it. */
const transaction = (counterpartyEmail: string, amount: number): Transaction => ({
  id: crypto.randomUUID(),
  counterpartyEmail,
  amount,
  createdAt: '2026-01-01T09:00:00.000Z',
});

let live: LiveApp | undefined;

afterEach(async () => {
  await live?.close();
  live = undefined;
});

describe('the live connection signs in with the access token (RT-1)', () => {
  it("[RT-1] a valid token connects, and the connection hears only its own user's events", async () => {
    live = await startLiveApp();
    const ada = await storedUserWithToken(live, A);
    const bob = await storedUserWithToken(live, B);
    const adaSocket = live.open({ token: ada.token });
    const bobSocket = live.open({ token: bob.token });
    await Promise.all([connected(adaSocket), connected(bobSocket)]);
    const adaHeard = heard(adaSocket);
    const bobHeard = heard(bobSocket);
    const adaNext = nextTransfer(adaSocket);
    const bobNext = nextTransfer(bobSocket);

    const forAda = transaction(B, 500);
    const forBob = transaction(A, 700);
    live.live.notifier.transferReceived(ada.user.id, forAda);
    live.live.notifier.transferReceived(bob.user.id, forBob);
    await Promise.all([adaNext, bobNext]);

    // Each event reaches its socket in the order sent, so Bob's first event being his own proves
    // Ada's never reached him.
    expect(adaHeard).toEqual([forAda]);
    expect(bobHeard).toEqual([forBob]);
  });

  const otherSecret = 'another-token-secret-0123456789abcdef';
  it.each([
    ['no token', () => ({ auth: undefined })],
    ['a token that is not a string', () => ({ auth: { token: 42 } })],
    ['a malformed token', () => ({ auth: { token: 'not-a-jwt' } })],
    [
      'a token signed with another secret',
      (h: LiveApp, userId: string) => ({
        auth: {
          token: handMadeToken(
            { alg: 'HS256', typ: 'JWT' },
            claimsFor(h, userId),
            hmacSigner('sha256', otherSecret),
          ),
        },
      }),
    ],
    [
      'a token sent in the URL instead of the handshake',
      (_h: LiveApp, _userId: string, token: string) => ({
        auth: undefined,
        extra: { query: { token } },
      }),
    ],
  ])('[RT-1] %s is refused as UNAUTHORIZED', async (_name, handshake) => {
    live = await startLiveApp();
    const { token, user } = await storedUserWithToken(live, A);
    const { auth, extra } = handshake(live, user.id, token) as {
      auth?: object;
      extra?: object;
    };
    expect(await refusalOf(live.open(auth, extra))).toBe('UNAUTHORIZED');
  });

  it('[RT-1] an expired token and a token whose user is gone are refused as UNAUTHORIZED', async () => {
    live = await startLiveApp();
    const { token } = await storedUserWithToken(live, A);
    const nobody = await tokenFor(live, crypto.randomUUID());
    live.clock.advance(ACCESS_TOKEN_TTL_SECONDS * 1000);
    // At exactly its expiry the token is refused; a fresh token for nobody is too.
    const fresh = await tokenFor(live, crypto.randomUUID());
    expect(await refusalOf(live.open({ token }))).toBe('UNAUTHORIZED');
    expect(await refusalOf(live.open({ token: nobody }))).toBe('UNAUTHORIZED');
    expect(await refusalOf(live.open({ token: fresh }))).toBe('UNAUTHORIZED');
  });

  it('[RT-1] the server closes an open connection when its token expires', async () => {
    live = await startLiveApp();
    const ada = await storedUserWithToken(live, A);
    // 300 ms of the token's hour are left when it connects.
    live.clock.advance(ACCESS_TOKEN_TTL_SECONDS * 1000 - 300);
    const socket = live.open({ token: ada.token });
    await connected(socket);
    const closed = disconnectReason(socket);
    // Open until then: it still hears its events.
    const next = nextTransfer(socket);
    live.live.notifier.transferReceived(ada.user.id, transaction(B, 100));
    await next;

    expect(await closed).toBe('io server disconnect');
  });

  it('[RT-1] a failing user store refuses the handshake as INTERNAL_ERROR and logs the cause, never the token', async () => {
    const lines: string[] = [];
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    live = await startLiveApp({ logger });
    const { token } = await storedUserWithToken(live, A);
    jest.spyOn(live.users, 'findById').mockRejectedValue(new Error('the store is down'));

    expect(await refusalOf(live.open({ token }))).toBe('INTERNAL_ERROR');
    const errors = lines.filter((line) => Number(JSON.parse(line).level) >= 50);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('the store is down');
    for (const line of lines) expect(line).not.toContain(token);
  });
});

describe('a transfer is announced live to its recipient only (RT-2)', () => {
  /** Ada, Bob (in two tabs) and Carol, each with 1000 ₪ and an open connection. */
  async function threeConnected() {
    const h = await startLiveApp();
    live = h;
    const ada = await account(h, A, 100_000);
    const bob = await account(h, B, 100_000);
    const carol = await account(h, C, 100_000);
    const sockets = {
      ada: h.open({ token: ada.token }),
      bob: h.open({ token: bob.token }),
      bobTab: h.open({ token: bob.token }),
      carol: h.open({ token: carol.token }),
    };
    await Promise.all(Object.values(sockets).map(connected));
    return { h, ada, bob, carol, sockets };
  }

  const idOf = (res: { body: unknown }) =>
    (res.body as { transaction: Transaction }).transaction.id;

  it('[RT-2] every open connection of the recipient hears the transfer as the recipient reads it', async () => {
    const { h, ada, sockets } = await threeConnected();
    const heardByBob = [nextTransfer(sockets.bob), nextTransfer(sockets.bobTab)];

    const res = await send(h, ada.token, { toEmail: B, amount: 1250 });
    expect(res.status).toBe(201);

    const { transaction } = res.body as { transaction: Transaction };
    const asBobReadsIt = { ...transaction, counterpartyEmail: A, amount: 1250 };
    expect(await Promise.all(heardByBob)).toEqual([asBobReadsIt, asBobReadsIt]);
  });

  it('[RT-2] the sender and a third user hear nothing', async () => {
    const { h, ada, bob, sockets } = await threeConnected();
    const adaHeard = heard(sockets.ada);
    const carolHeard = heard(sockets.carol);
    const bobNext = nextTransfer(sockets.bob);
    expect((await send(h, ada.token, { toEmail: B, amount: 100 })).status).toBe(201);
    await bobNext;

    // A connection hears its events in the order sent, so the first event Ada and Carol hear
    // being a later transfer to each of them proves Ada-to-Bob reached neither.
    const nexts = [nextTransfer(sockets.ada), nextTransfer(sockets.carol)];
    const toAda = await send(h, bob.token, { toEmail: A, amount: 200 });
    const toCarol = await send(h, bob.token, { toEmail: C, amount: 300 });
    await Promise.all(nexts);
    expect(adaHeard.map(({ id }) => id)).toEqual([idOf(toAda)]);
    expect(carolHeard.map(({ id }) => id)).toEqual([idOf(toCarol)]);
  });

  it('[RT-2] a refused transfer announces nothing', async () => {
    const { h, ada, bob, carol, sockets } = await threeConnected();
    const bobHeard = heard(sockets.bob);
    const key = crypto.randomUUID();
    expect((await send(h, ada.token, { toEmail: C, amount: 100 }, key)).status).toBe(201);

    const refused = [
      await send(h, ada.token, { toEmail: B, amount: 100_001 }),
      await send(h, bob.token, { toEmail: B, amount: 100 }),
      await send(h, ada.token, { toEmail: B, amount: 100 }, key),
    ];
    expect(refused.map((res) => (res.body as { code: string }).code)).toEqual([
      'INSUFFICIENT_FUNDS',
      'SELF_TRANSFER',
      'IDEMPOTENCY_KEY_REUSED',
    ]);

    // As above: the first event Bob hears is the later transfer that was accepted.
    const bobNext = nextTransfer(sockets.bob);
    const accepted = await send(h, carol.token, { toEmail: B, amount: 500 });
    await bobNext;
    expect(bobHeard.map(({ id }) => id)).toEqual([idOf(accepted)]);
  });

  it('[RT-2] a repeated request announces the same id again and moves the money once', async () => {
    const { h, ada, sockets } = await threeConnected();
    const twice = nextTransfers(sockets.bob, 2);
    const key = crypto.randomUUID();

    const first = await send(h, ada.token, { toEmail: B, amount: 400 }, key);
    const repeat = await send(h, ada.token, { toEmail: B, amount: 400 }, key);
    expect([first.status, repeat.status]).toEqual([201, 201]);

    expect((await twice).map(({ id }) => id)).toEqual([idOf(first), idOf(first)]);
    expect((await h.users.findById(ada.user.id))?.balance).toBe(99_600);
  });
});
