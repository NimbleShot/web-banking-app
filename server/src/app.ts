// The Express app, built from its dependencies; only server.ts opens a port (docs/decisions/0009).
import express, { type Express, type Request, type Router } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Clock } from './clock';
import type { AppConfig } from './config';
import { bearerAuthHandler } from './http/auth';
import { corsForFrontEnd } from './http/cors';
import { contractMiddleware, type ResponseViolation } from './http/contract';
import { errorHandler, notFound } from './http/errors';
import { createMcpEndpoint, type McpDoor } from './http/mcp';
import { createTelegramWebhook, type TelegramDoor } from './http/telegram';
import { createTestOutboxRouter } from './http/test-outbox';
import type { Notifier } from './live';
import type { Mailer } from './mail/mailer';
import { OutboxMailer } from './mail/outbox';
import type { PasswordResetRepository } from './repositories/password-resets';
import type { PendingSignUpRepository } from './repositories/pending-sign-ups';
import type { TransactionRepository } from './repositories/transactions';
import type { UserRepository } from './repositories/users';
import { createRoutes } from './routes';
import { createAuthenticationService } from './services/authentication';
import { cannedReplier, type Replier } from './services/chat';
import type { DocumentAnswerer } from './services/document-answers';
import { createTokenService, type TokenService } from './services/tokens';

/** Requests whose log line must not name the client's address: the visitor chat's (RAG-7). */
const isAnonymous = (url: string | undefined) => url?.startsWith('/api/v1/documents/') ?? false;

/**
 * The only headers an anonymous request's line keeps. An allowlist, since proxies name the
 * client's address in headers of their own (X-Forwarded-For, X-Real-IP, X-Envoy-External-Address,
 * …) that no list of them can be sure to cover.
 */
const ANONYMOUS_HEADERS = ['content-type', 'content-length', 'accept'];

/** A serialized request without its address, for the anonymous requests; others as they are. */
function withoutAddress(req: {
  url?: string;
  headers?: Record<string, unknown>;
  remoteAddress?: unknown;
  remotePort?: unknown;
}) {
  if (!isAnonymous(req.url)) return req;
  const rest = { ...req };
  delete rest.remoteAddress;
  delete rest.remotePort;
  const headers = Object.fromEntries(
    Object.entries(req.headers ?? {}).filter(([name]) => ANONYMOUS_HEADERS.includes(name)),
  );
  return { ...rest, headers };
}

export type Repositories = {
  users: UserRepository;
  pendingSignUps: PendingSignUpRepository;
  passwordResets: PasswordResetRepository;
  transactions: TransactionRepository;
};

export type AppDeps = {
  config: AppConfig;
  logger: Logger;
  clock: Clock;
  mailer: Mailer;
  repositories: Repositories;
  /** Announces received transfers to open pages (docs/decisions/0018); none by default. */
  notifier?: Notifier;
  /** Writes the help chat's replies (docs/decisions/0019); the fixed answers by default. */
  replier?: Replier;
  /** The document bot's webhook (RAG-3, docs/decisions/0021); none unless configured. */
  telegram?: TelegramDoor;
  /** The documents for AI clients over MCP (RAG-4, docs/decisions/0021); none unless configured. */
  mcp?: McpDoor;
  /**
   * Answers the visitor chat's questions from the public documents (RAG-7, docs/decisions/0023);
   * without it that operation answers 503.
   */
  documents?: DocumentAnswerer;
  /** The one token service, when the caller shares it (server.ts, with the live connection). */
  tokens?: TokenService;
  /** Tests only: validate every response against the contract and report the ones that break it. */
  onResponseViolation?: (violation: ResponseViolation) => void;
};

/**
 * `routes` defaults to the contract's operations; tests pass their own router to put a handler
 * behind the same pipeline.
 */
export function createApp(deps: AppDeps, routes?: Router): Express {
  // One token service signs (routes) and verifies (the token check and the live connection's).
  const tokens =
    deps.tokens ?? createTokenService({ secret: deps.config.jwtSecret, clock: deps.clock });
  const app = express();
  app.disable('x-powered-by');
  // How many proxies sit in front: the client address (SEC-2) comes from X-Forwarded-For only then.
  app.set('trust proxy', deps.config.trustProxy);
  // Each request's line names the client address the rate limits count, so the proxy count can be
  // checked on the host with a forged X-Forwarded-For (DP-5).
  // The visitor chat's request line names no address in any form (RAG-7, docs/decisions/0023):
  // its answer line carries only a keyed hash, which the address beside it would undo.
  app.use(
    pinoHttp({
      logger: deps.logger,
      customProps: (req) => (isAnonymous(req.url) ? {} : { clientIp: (req as Request).ip }),
      serializers: { req: withoutAddress },
    }),
  );
  // Ahead of the contract, so error answers carry these headers too and the front end's
  // preflights (OPTIONS, which the contract doesn't list) are answered here (SEC-3).
  app.use(helmet());
  app.use(corsForFrontEnd(deps.config.corsOrigin));
  const bearerAuth = bearerAuthHandler(
    createAuthenticationService({ tokens, users: deps.repositories.users }),
  );
  // Telegram's deliveries (RAG-3): not a contract operation, so ahead of the contract, which
  // would answer it 404. It parses its own body, and only after the secret header is checked.
  if (deps.telegram) app.use(createTelegramWebhook(deps.telegram, deps.logger));
  // The MCP endpoint (RAG-4): the same, ahead of the contract with its own parser, after its
  // per-address limit.
  if (deps.mcp) app.use(createMcpEndpoint(deps.mcp, deps));
  // Test-only passcode route (ADR-0012): only for the in-memory outbox, never in production, and
  // ahead of the contract, which would answer it 404.
  if (deps.mailer instanceof OutboxMailer && deps.config.nodeEnv !== 'production') {
    app.use(createTestOutboxRouter(deps.mailer));
  }
  app.use(contractMiddleware({ bearerAuth, onResponseViolation: deps.onResponseViolation }));
  const notifier = deps.notifier ?? { transferReceived: () => undefined };
  const replier = deps.replier ?? cannedReplier;
  app.use(routes ?? createRoutes({ ...deps, tokens, notifier, replier }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
