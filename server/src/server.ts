// Entry point: read the configuration, open the storage, build the app, listen.
import { createApp } from './app';
import { systemClock } from './clock';
import { ConfigError, listenHost, loadConfig } from './config';
import type { McpDoor } from './http/mcp';
import type { TelegramDoor } from './http/telegram';
import { createLive } from './live';
import { createLogger } from './logger';
import { createMailer } from './mail/create-mailer';
import { buildReplier } from './services/create-replier';
import { buildDocumentSearch } from './services/document-search';
import { StorageError } from './repositories/mongo/models';
import { createTokenService } from './services/tokens';
import { openStorage } from './storage';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel);
  // The refusals come before any connection: the mailer's (SEC-5.d), then the storage's.
  const mailer = createMailer(config);
  // The document index is checked before any connection opens: one built with another embedding
  // model stops the start (RAG-2, docs/decisions/0021).
  const documentSearch = config.documentSearch && buildDocumentSearch(config.documentSearch);
  const storage = await openStorage(config);
  // Langfuse allows one tracer per process: started once, shared by the assistant and the
  // document bot. Its libraries load only when tracing is configured.
  let tracing: import('./services/tracing').Tracing | undefined;
  if (config.tracing) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when configured
    const { startTracing } = require('./services/tracing') as typeof import('./services/tracing');
    tracing = startTracing(config.tracing);
  }
  let replier: Awaited<ReturnType<typeof buildReplier>>;
  let telegram: TelegramDoor | undefined;
  let documents: import('./services/document-answers').DocumentAnswerer | undefined;
  let mcp: McpDoor | undefined;
  try {
    replier = await buildReplier(config, logger, {
      repositories: storage.repositories,
      clock: systemClock,
      ...(storage.client && { client: storage.client }),
      ...(tracing && { tracing }),
      // The assistant searches the same documents as the other doors (RAG-5).
      ...(documentSearch && { documents: documentSearch }),
    });
    // The document answerer (RAG-3, RAG-7) loads its libraries only when configured. One for
    // the Telegram bot and the visitor chat, so the day's answer cap counts both. The bot asks
    // Telegram who it is in the background, so Telegram can't hold up the start.
    if (config.assistant && documentSearch) {
      const { buildTelegramDoor, documentAnswerer } =
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when configured
        require('./services/document-bot') as typeof import('./services/document-bot');
      documents = documentAnswerer(config, {
        search: documentSearch,
        clock: systemClock,
        logger,
        ...(tracing && { tracing }),
      });
      if (config.telegram) {
        telegram = buildTelegramDoor(config.telegram, { answerer: documents, logger });
      }
    }
    // The MCP endpoint (RAG-4) comes with document search; its SDK loads only then.
    if (documentSearch) {
      const { buildMcpDoor } =
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when configured
        require('./services/document-mcp') as typeof import('./services/document-mcp');
      mcp = buildMcpDoor({ search: documentSearch, clock: systemClock, logger });
    }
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
      ...(telegram && { telegram }),
      ...(mcp && { mcp }),
      ...(documents && { documents }),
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
      {
        address,
        port,
        nodeEnv: config.nodeEnv,
        storage: storage.kind,
        documentSearch: documentSearch
          ? { model: documentSearch.model, passages: documentSearch.passages }
          : 'off',
      },
      'server listening',
    );
  });
  live.attach(server);
}

main().catch((error: unknown) => {
  // These two messages name what to fix and never a secret or the database address.
  const known = error instanceof ConfigError || error instanceof StorageError;
  // Anything else by its stack only: a library error's own fields (a request's URL with a token
  // in it, say) are never printed.
  console.error(known ? error.message : error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
