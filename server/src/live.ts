// Live notifications over Socket.IO (docs/decisions/0018, the contract's `x-socket-events`). A
// connection signs in with the access token in its handshake and joins its user's room only; it
// is closed when the token expires (RT-1). A received transfer goes to that room (RT-2).
import type { Server as HttpServer } from 'node:http';
import { decodeJwt } from 'jose';
import type { Logger } from 'pino';
import { Server } from 'socket.io';
import type { components } from '../../api/generated/schema';
import type { Clock } from './clock';
import type { AppConfig } from './config';
import type { UserRepository } from './repositories/users';
import { createAuthenticationService } from './services/authentication';
import type { TokenService } from './services/tokens';

type Transaction = components['schemas']['Transaction'];

/** The events the server sends, named as in the contract's `x-socket-events`. */
export type ServerToClientEvents = {
  transferReceived: (transaction: Transaction) => void;
};

/** What a client reads as the `connect_error` message when its handshake is refused. */
export const REFUSED = { unauthorized: 'UNAUTHORIZED', internal: 'INTERNAL_ERROR' } as const;

type SocketData = {
  /** From the verified token only, never from anything else the client sends. */
  userId: string;
  /** The token's `exp`, in milliseconds. */
  expiresAt: number;
};

/** Tells a user's open pages about their account. */
export type Notifier = {
  /** `transaction` as `userId`, its recipient, reads it, to every open connection of theirs. */
  transferReceived(userId: string, transaction: Transaction): void;
};

export type LiveDeps = {
  config: AppConfig;
  clock: Clock;
  logger: Logger;
  /** The app's one token service, so a handshake and a request check a token alike. */
  tokens: TokenService;
  users: UserRepository;
};

export type Live = {
  notifier: Notifier;
  /** Answers Socket.IO's path on `server`, beside the Express app it already serves. */
  attach(server: HttpServer): void;
  /** Closes every connection and the HTTP server it is attached to. */
  close(): Promise<void>;
};

const roomOf = (userId: string) => `user:${userId}`;

export function createLive(deps: LiveDeps): Live {
  // The same check as a request's bearer token: valid by the clock, and its user still exists.
  const auth = createAuthenticationService({ tokens: deps.tokens, users: deps.users });
  const io = new Server<
    Record<string, never>,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
  >({
    serveClient: false,
    // A browser may use the polling transport from the front end's origin only (SEC-3).
    cors: { origin: [deps.config.corsOrigin] },
  });

  /** The handshake's user and expiry, or the message it is refused with. */
  async function signIn(handshakeAuth: unknown): Promise<SocketData | string> {
    // Only `auth` is read: a token in the URL would reach access logs, so it is never looked for.
    const token = (handshakeAuth as { token?: unknown } | undefined)?.token;
    if (typeof token !== 'string') return REFUSED.unauthorized;
    try {
      const userId = await auth.authenticate(token);
      if (userId === undefined) return REFUSED.unauthorized;
      // Verified above, and every accepted token has `exp` (requiredClaims).
      return { userId, expiresAt: (decodeJwt(token).exp as number) * 1000 };
    } catch (error) {
      // As for a request (http/auth.ts): the cause is logged, never the token.
      deps.logger.error({ err: error }, 'live connection token check failed');
      return REFUSED.internal;
    }
  }

  io.use((socket, next) => {
    void signIn(socket.handshake.auth).then((result) => {
      if (typeof result === 'string') {
        next(new Error(result));
        return;
      }
      socket.data = result;
      next();
    });
  });

  io.on('connection', (socket) => {
    void socket.join(roomOf(socket.data.userId));
    // The token is checked once, at the handshake, so the connection ends when the token does.
    const untilExpiry = socket.data.expiresAt - deps.clock.now().getTime();
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, untilExpiry));
    socket.on('disconnect', () => clearTimeout(expiry));
  });

  return {
    notifier: {
      transferReceived(userId, transaction) {
        io.to(roomOf(userId)).emit('transferReceived', transaction);
      },
    },
    attach(server) {
      io.attach(server);
    },
    close: () => io.close(),
  };
}
