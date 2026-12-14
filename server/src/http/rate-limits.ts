// Per-client-address limits on the operations that test credentials or send email
// (SEC-2, docs/decisions/0011).
import type { Request, RequestHandler, Response } from 'express';
import {
  type AugmentedRequest,
  type ClientRateLimitInfo,
  ipKeyGenerator,
  type Options,
  rateLimit,
  type Store,
} from 'express-rate-limit';
import type { Logger } from 'pino';
import type { Clock } from '../clock';
import { authenticatedUserId } from './auth';
import { problem, sendProblem } from './problem';

/** Failed credential checks (login, verifyOtp, resetPassword) allowed per window. */
export const CREDENTIAL_FAILURE_LIMIT = 10;
export const CREDENTIAL_WINDOW_MS = 15 * 60 * 1000;
/** Requests that send email (signUp, resendOtp, requestPasswordReset) allowed per window. */
export const EMAIL_REQUEST_LIMIT = 20;
export const EMAIL_WINDOW_MS = 60 * 60 * 1000;
/** Chat messages each account may send per window (CB-1, docs/decisions/0019). */
export const CHAT_MESSAGE_LIMIT = 30;
export const CHAT_WINDOW_MS = 60 * 60 * 1000;
/**
 * Help desk calls each account may start per window (VC-1, docs/decisions/0024); with calls
 * configured, every attempt counts, one whose email failed included.
 */
export const CALL_LIMIT = 5;
export const CALL_WINDOW_MS = 60 * 60 * 1000;
/** The visitor chat's questions per client address per hour (RAG-7), as a Telegram chat's. */
export const DOCUMENT_QUESTION_LIMIT = 10;
export const DOCUMENT_QUESTION_WINDOW_MS = 60 * 60 * 1000;
/**
 * Requests to the public MCP endpoint per client address per window (RAG-4, docs/decisions/0021).
 * A client's session takes a few (initialize, the tool list) and then one per tool call.
 */
export const MCP_REQUEST_LIMIT = 60;
export const MCP_WINDOW_MS = 10 * 60 * 1000;

/**
 * A sliding window kept in memory, read from the app's clock: per client, the times of the hits
 * that count. A hit counts for exactly `windowMs` (still counted at the very instant the window
 * is over), so "N within 15 minutes" holds for any 15 minutes, not just from a client's first
 * request. The library's own memory store resets a client's whole count at once instead.
 */
export class SlidingWindowStore implements Store {
  readonly localKeys = true;
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly clock: Clock,
    private readonly windowMs: number,
  ) {}

  /** Drops the hits that have left the window; forgets a client with none left. */
  private live(key: string, now: number): number[] {
    const times = (this.hits.get(key) ?? []).filter((time) => now - time <= this.windowMs);
    if (times.length > 0) this.hits.set(key, times);
    else this.hits.delete(key);
    return times;
  }

  private info(times: number[]): ClientRateLimitInfo {
    const oldest = times[0];
    return {
      totalHits: times.length,
      resetTime: oldest === undefined ? undefined : new Date(oldest + this.windowMs),
    };
  }

  increment(key: string): ClientRateLimitInfo {
    const now = this.clock.now().getTime();
    const times = this.live(key, now);
    times.push(now);
    this.hits.set(key, times);
    // No resetTime here on purpose: with it, the library's give-back compares it with the real
    // `Date.now()` and skips giving back when the app's clock is behind the real one (tests).
    // The 429 handler reads the reset time from `get` instead.
    return { totalHits: times.length, resetTime: undefined };
  }

  /** Gives back the newest hit (the request that is being given back made it). */
  decrement(key: string): void {
    const times = this.hits.get(key);
    if (!times) return;
    times.pop();
    if (times.length === 0) this.hits.delete(key);
  }

  get(key: string): ClientRateLimitInfo | undefined {
    const times = this.live(key, this.clock.now().getTime());
    return times.length > 0 ? this.info(times) : undefined;
  }

  resetKey(key: string): void {
    this.hits.delete(key);
  }

  resetAll(): void {
    this.hits.clear();
  }
}

export type RateLimiters = {
  /** Counts only the answers that failed a credential check (401); everything else is given back. */
  credentials: RequestHandler;
  /**
   * Counts every request that reaches it, a client that hangs up before the answer included
   * (SEC-6), except the 429s it answers itself.
   */
  email: RequestHandler;
  /**
   * Counts every chat message of an account, keyed by the token's user, not the address
   * (docs/decisions/0019), except the 429s it answers itself. Mounted after the token check.
   */
  chat: RequestHandler;
  /**
   * Counts every visitor-chat question from one client address (RAG-7), except the 429s it
   * answers itself.
   */
  documents: RequestHandler;
  /**
   * Counts every help desk call an account starts (VC-1), keyed by the token's user, except the
   * 429s it answers itself. Mounted after the token check.
   */
  calls: RequestHandler;
};

/**
 * The 429 problem, with Retry-After as whole seconds until the oldest counted hit leaves the
 * window (at least 1). With `giveBack`, the refused request's own hit is taken back first, so
 * hammering while limited can't extend the wait.
 */
function tooManyRequests(clock: Clock, store: Store, { giveBack = false } = {}) {
  return async (req: Request, res: Response, _next: unknown, options: Options): Promise<void> => {
    const key = (req as AugmentedRequest)[options.requestPropertyName]?.key;
    if (giveBack && key !== undefined) await store.decrement(key);
    const resetTime = key === undefined ? undefined : (await store.get?.(key))?.resetTime;
    const seconds = resetTime ? Math.ceil((resetTime.getTime() - clock.now().getTime()) / 1000) : 1;
    res.setHeader('Retry-After', String(Math.max(1, seconds)));
    sendProblem(res, problem(429, 'RATE_LIMITED', 'Too many requests'));
  };
}

/** The client's address as the limiters count it: an IPv6 address by its /56 network. */
export function clientKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? '');
}

/** What every address-keyed limiter shares: no rate headers, the client's address, the app's log. */
function sharedOptions(logger: Logger) {
  return {
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: clientKey,
    logger: {
      error: (error: unknown, message?: string) => logger.error({ err: error }, message),
      warn: (error: unknown, message?: string) => logger.warn({ err: error }, message),
    },
  };
}

/**
 * Five limiters, each with its own store, so build them once per app: the credential limiter is
 * shared by its three operations, the email limiter by its three. Their client is `req.ip`, which
 * is the socket's address unless the app was told how many proxies to trust; the documents
 * limiter's client is the same address. The chat and call limiters' client is the signed-in user.
 */
export function createRateLimiters({
  clock,
  logger,
}: {
  clock: Clock;
  logger: Logger;
}): RateLimiters {
  const shared = sharedOptions(logger);
  const credentialStore = new SlidingWindowStore(clock, CREDENTIAL_WINDOW_MS);
  const emailStore = new SlidingWindowStore(clock, EMAIL_WINDOW_MS);
  const chatStore = new SlidingWindowStore(clock, CHAT_WINDOW_MS);
  const documentStore = new SlidingWindowStore(clock, DOCUMENT_QUESTION_WINDOW_MS);
  const callStore = new SlidingWindowStore(clock, CALL_WINDOW_MS);
  return {
    credentials: rateLimit({
      ...shared,
      store: credentialStore,
      handler: tooManyRequests(clock, credentialStore),
      windowMs: CREDENTIAL_WINDOW_MS,
      limit: CREDENTIAL_FAILURE_LIMIT,
      skipSuccessfulRequests: true,
      requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    }),
    email: rateLimit({
      ...shared,
      store: emailStore,
      // Only the limiter's own 429 is given back, by its handler. The library's
      // `skipFailedRequests` would also give back a request whose client hung up before the
      // answer, while its handler goes on to send the passcode (SEC-6).
      handler: tooManyRequests(clock, emailStore, { giveBack: true }),
      windowMs: EMAIL_WINDOW_MS,
      limit: EMAIL_REQUEST_LIMIT,
    }),
    chat: rateLimit({
      ...shared,
      keyGenerator: (_req: Request, res: Response) => authenticatedUserId(res),
      store: chatStore,
      handler: tooManyRequests(clock, chatStore, { giveBack: true }),
      windowMs: CHAT_WINDOW_MS,
      limit: CHAT_MESSAGE_LIMIT,
    }),
    documents: rateLimit({
      ...shared,
      store: documentStore,
      handler: tooManyRequests(clock, documentStore, { giveBack: true }),
      windowMs: DOCUMENT_QUESTION_WINDOW_MS,
      limit: DOCUMENT_QUESTION_LIMIT,
    }),
    calls: rateLimit({
      ...shared,
      keyGenerator: (_req: Request, res: Response) => authenticatedUserId(res),
      store: callStore,
      handler: tooManyRequests(clock, callStore, { giveBack: true }),
      windowMs: CALL_WINDOW_MS,
      limit: CALL_LIMIT,
    }),
  };
}

/**
 * The MCP endpoint's limiter (RAG-4): every request from one client address counts, except the
 * 429s it answers itself. Its own store, so build it once per app.
 */
export function createMcpRateLimiter({
  clock,
  logger,
}: {
  clock: Clock;
  logger: Logger;
}): RequestHandler {
  const store = new SlidingWindowStore(clock, MCP_WINDOW_MS);
  return rateLimit({
    ...sharedOptions(logger),
    store,
    handler: tooManyRequests(clock, store, { giveBack: true }),
    windowMs: MCP_WINDOW_MS,
    limit: MCP_REQUEST_LIMIT,
  });
}
