// Entry point: read the configuration, open the storage, build the app, listen.
import { createApp } from './app';
import { systemClock } from './clock';
import { ConfigError, listenHost, loadConfig } from './config';
import { createLive } from './live';
import { createLogger } from './logger';
import { createMailer } from './mail/create-mailer';
import { buildReplier } from './services/create-replier';
import { StorageError } from './repositories/mongo/models';
import { createTokenService } from './services/tokens';
import { openStorage } from './storage';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel);
  // The refusals come before any connection: the mailer's (SEC-5.d), then the storage's.
  const mailer = createMailer(config);
  const storage = await openStorage(config);
  let replier: Awaited<ReturnType<typeof buildReplier>>;
  try {
    replier = await buildReplier(config, logger, {
      repositories: storage.repositories,
      clock: systemClock,
      ...(storage.client && { client: storage.client }),
    });
  } catch (error) {
    // The assistant's conversation store may fail to set up; the connection must not keep the
    // process alive after it.
    await storage.close();
    throw error;
  }
  // One token service for the routes and the live connection, which shares the API's port
  // (docs/decisions/0018).
  const tokens = createTokenService({ secret: config.jwtSecret, clock: systemClock });
  const live = createLive({
    config,
    logger,
    clock: systemClock,
    tokens,
    users: storage.repositories.users,
  });
  let app: ReturnType<typeof createApp>;
  try {
    app = createApp({
      config,
      logger,
      clock: systemClock,
      mailer,
      repositories: storage.repositories,
      tokens,
      notifier: live.notifier,
      replier,
    });
  } catch (error) {
    // An open database connection would keep the process alive after the failure.
    await storage.close();
    throw error;
  }
  // Express 5 hands a failed bind (port taken, no permission) to this callback.
  const server = app.listen(config.port, listenHost(config.nodeEnv), (error?: Error) => {
    if (error) {
      logger.fatal({ err: error, port: config.port }, 'server could not listen');
      process.exitCode = 1;
      // An open database connection would keep the process alive.
      void storage.close();
      return;
    }
    const bound = server.address();
    const { address, port } =
      typeof bound === 'object' && bound ? bound : { address: undefined, port: config.port };
    logger.info(
      { address, port, nodeEnv: config.nodeEnv, storage: storage.kind },
      'server listening',
    );
  });
  live.attach(server);
}

main().catch((error: unknown) => {
  // These two messages name what to fix and never a secret or the database address.
  const known = error instanceof ConfigError || error instanceof StorageError;
  console.error(known ? error.message : error);
  process.exitCode = 1;
});
