// A fresh app per test (docs/decisions/0009), with its responses checked against the contract.
import type { Router } from 'express';
import type { Logger } from 'pino';
import { type AppDeps, createApp } from '../../src/app';
import { type AppConfig, DEV_CORS_ORIGIN } from '../../src/config';
import type { ResponseViolation } from '../../src/http/contract';
import type { Notifier } from '../../src/live';
import type { Replier } from '../../src/services/chat';
import { createLogger } from '../../src/logger';
import { OutboxMailer } from '../../src/mail/outbox';
import { InMemoryPasswordResetRepository } from '../../src/repositories/password-resets';
import { InMemoryPendingSignUpRepository } from '../../src/repositories/pending-sign-ups';
import { InMemoryTransactionRepository } from '../../src/repositories/transactions';
import { InMemoryUserRepository } from '../../src/repositories/users';
import { createTokenService } from '../../src/services/tokens';
import { ManualClock } from './clock';
import type { McpDoor } from '../../src/http/mcp';
import type { TelegramDoor } from '../../src/http/telegram';
import type { DocumentAnswerer } from '../../src/services/document-answers';

const violations: ResponseViolation[] = [];

/**
 * Secrets for tests only, each at least 32 bytes as the server requires. They protect nothing:
 * real ones are generated per environment (server/.env.example says how).
 */
export const TEST_SECRETS = {
  JWT_SECRET: 'test-only-token-secret-0123456789abcdef',
  PASSCODE_SECRET: 'test-only-passcode-secret-0123456789abcdef',
  /** Read only with MAILER=resend. */
  RESEND_API_KEY: 're_test_only_key_0123456789',
  /** Read only with CHAT_REPLIER=llm. */
  LLM_API_KEY: 'llm-test-only-key-0123456789abcdef',
  /** Read only with CHAT_REPLIER=assistant; nothing is sent in tests. */
  LANGFUSE_SECRET_KEY: 'sk-lf-test-only-0123456789abcdef',
  /** Read only with DOCUMENT_SEARCH=on; nothing is sent in tests. */
  EMBEDDING_API_KEY: 'emb-test-only-key-0123456789abcdef',
  /** Read only with DOCUMENT_SEARCH=on; the bot never reaches Telegram in tests. */
  TELEGRAM_BOT_TOKEN: '123456:test-only-bot-token-0123456789abcdef',
  /** Read only with DOCUMENT_SEARCH=on. */
  TELEGRAM_WEBHOOK_SECRET: 'test-only-webhook-secret-0123456789abcdef',
} as const;

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    listenHost: '127.0.0.1',
    nodeEnv: 'test',
    logLevel: 'silent',
    corsOrigin: DEV_CORS_ORIGIN,
    mailer: 'outbox',
    chatReplier: 'canned',
    jwtSecret: TEST_SECRETS.JWT_SECRET,
    passcodeSecret: TEST_SECRETS.PASSCODE_SECRET,
    trustProxy: 0,
    ...overrides,
  };
}

export type TestAppOptions = {
  /** Replaces the contract's operations, to put a handler behind the real pipeline. */
  routes?: Router;
  /** Overrides the test configuration. */
  config?: Partial<AppConfig>;
  /** Replaces the silent logger, e.g. with createLogger(level, destination) to capture lines. */
  logger?: Logger;
  /** Receives the live announcements (startLiveApp in test/support/live.ts); none by default. */
  notifier?: Notifier;
  /** Writes the chat's replies; the fixed answers by default. */
  replier?: Replier;
  /** The document bot's webhook (RAG-3); none by default. */
  telegram?: TelegramDoor;
  /** The MCP endpoint (RAG-4); none by default. */
  mcp?: McpDoor;
  /** The visitor chat's answerer (RAG-7); none by default, so that operation answers 503. */
  documents?: DocumentAnswerer;
};

/**
 * The app as production builds it, plus response validation, with its in-memory parts in reach:
 * the outbox, a clock that moves only when the test says, and the stores.
 */
export function buildTestHarness({
  routes,
  config = {},
  logger = createLogger('silent'),
  notifier,
  replier,
  telegram,
  mcp,
  documents,
}: TestAppOptions = {}) {
  const clock = new ManualClock();
  const outbox = new OutboxMailer();
  const users = new InMemoryUserRepository();
  const pendingSignUps = new InMemoryPendingSignUpRepository();
  const passwordResets = new InMemoryPasswordResetRepository();
  const transactions = new InMemoryTransactionRepository(users);
  const appConfig = testConfig(config);
  // Built here, as server.ts does, so the live connection can share it (test/support/live.ts).
  const tokens = createTokenService({ secret: appConfig.jwtSecret, clock });
  const deps: AppDeps = {
    config: appConfig,
    logger,
    clock,
    mailer: outbox,
    repositories: { users, pendingSignUps, passwordResets, transactions },
    tokens,
    ...(notifier && { notifier }),
    ...(replier && { replier }),
    ...(telegram && { telegram }),
    ...(mcp && { mcp }),
    ...(documents && { documents }),
    onResponseViolation: (violation) => violations.push(violation),
  };
  return {
    app: createApp(deps, routes),
    deps,
    clock,
    tokens,
    outbox,
    users,
    pendingSignUps,
    passwordResets,
    transactions,
  };
}

/** The app as production builds it, plus response validation. */
export function buildTestApp(options: TestAppOptions = {}) {
  return buildTestHarness(options).app;
}

/** Returns the violations recorded so far and clears them. */
export function takeResponseViolations(): ResponseViolation[] {
  return violations.splice(0);
}

/** Run after every test (setup.ts): a response that broke the contract fails the test. */
export function assertNoResponseViolations(): void {
  const found = takeResponseViolations();
  if (found.length === 0) return;
  const lines = found.map(
    ({ method, path, status, errors }) =>
      `  ${method} ${path} -> ${status}: ${errors.map((e) => `${e.path} ${e.message}`).join('; ')}`,
  );
  throw new Error(
    `[CT-4.c] ${found.length} response(s) broke api/openapi.yaml:\n${lines.join('\n')}`,
  );
}
