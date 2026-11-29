// A test app with live notifications, listening on a free loopback port, so real Socket.IO clients
// connect as the page does (docs/decisions/0018). The stores and clock stay in reach.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  io as connectClient,
  type ManagerOptions,
  type Socket,
  type SocketOptions,
} from 'socket.io-client';
import type { components } from '../../../api/generated/schema';
import { createLive } from '../../src/live';
import { buildTestHarness, type TestAppOptions } from './app';

type Transaction = components['schemas']['Transaction'];

export async function startLiveApp(options: TestAppOptions = {}) {
  const h = buildTestHarness(options);
  const live = createLive({
    config: h.deps.config,
    clock: h.clock,
    logger: h.deps.logger,
    users: h.users,
  });
  const server = createServer(h.app);
  live.attach(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sockets: Socket[] = [];
  return {
    ...h,
    live,
    server,
    /** A client with `auth` in its handshake. It never reconnects by itself. */
    open(auth?: object, extra: Partial<ManagerOptions & SocketOptions> = {}): Socket {
      const socket = connectClient(url, { auth, reconnection: false, forceNew: true, ...extra });
      sockets.push(socket);
      return socket;
    },
    /** Disconnects every client, then closes the live server and the HTTP server. */
    async close(): Promise<void> {
      sockets.forEach((socket) => socket.disconnect());
      await live.close();
    },
  };
}

export type LiveApp = Awaited<ReturnType<typeof startLiveApp>>;

/** Resolves once the socket is connected; rejects with the refusal. */
export const connected = (socket: Socket) =>
  new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });

/** The message a refused handshake gives; rejects if the socket connects instead. */
export const refusalOf = (socket: Socket) =>
  new Promise<string>((resolve, reject) => {
    socket.once('connect', () => reject(new Error('the connection was accepted')));
    socket.once('connect_error', (error) => resolve(error.message));
  });

/** Every `transferReceived` the socket hears, in order. */
export function heard(socket: Socket): Transaction[] {
  const events: Transaction[] = [];
  socket.on('transferReceived', (transaction: Transaction) => events.push(transaction));
  return events;
}

/** The next `transferReceived` the socket hears. */
export const nextTransfer = (socket: Socket) =>
  new Promise<Transaction>((resolve) => socket.once('transferReceived', resolve));

/** The reason the server gives when it closes the socket. */
export const disconnectReason = (socket: Socket) =>
  new Promise<string>((resolve) => socket.once('disconnect', (reason) => resolve(reason)));
