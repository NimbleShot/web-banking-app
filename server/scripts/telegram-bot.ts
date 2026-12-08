// Runs the document bot on this machine by long polling (RAG-3, docs/decisions/0021): it asks
// Telegram for new messages, so no public address is needed. It reads server/.env:
// DOCUMENT_SEARCH=on with EMBEDDING_MODEL and EMBEDDING_API_KEY, TELEGRAM_BOT_TOKEN and
// TELEGRAM_WEBHOOK_SECRET, CHAT_REPLIER=assistant with LLM_MODEL and LLM_API_KEY, and the
// Langfuse keys when tracing is wanted. Stop it with Ctrl+C.
//
//   npm run bot -w server                   refuses while a webhook is set (the live server)
//   npm run bot -w server -- --take-over    removes the webhook and polls here instead
import { systemClock } from '../src/clock';
import { loadConfig } from '../src/config';
import { createLogger } from '../src/logger';
import { createDocumentBot, documentAnswerer } from '../src/services/document-bot';
import { buildDocumentSearch } from '../src/services/document-search';
import { startTracing } from '../src/services/tracing';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (!config.documentSearch || !config.telegram) {
    throw new Error(
      'Set DOCUMENT_SEARCH=on, EMBEDDING_MODEL, EMBEDDING_API_KEY, TELEGRAM_BOT_TOKEN, ' +
        'TELEGRAM_WEBHOOK_SECRET and CHAT_REPLIER=assistant in server/.env',
    );
  }
  const logger = createLogger(config.logLevel);
  const search = buildDocumentSearch(config.documentSearch);
  const tracing = startTracing(config.tracing);
  const bot = createDocumentBot({
    token: config.telegram.botToken,
    answerer: documentAnswerer(config, {
      search,
      clock: systemClock,
      logger,
      ...(tracing && { tracing }),
    }),
    logger,
  });
  // Starting to poll deletes the webhook, which would cut the live server off.
  const hook = await bot.api.getWebhookInfo();
  if (hook.url && !process.argv.includes('--take-over')) {
    throw new Error(
      `A webhook is set (${new URL(hook.url).host}), so the live server gets the messages. ` +
        'Run with --take-over to remove it and poll here; set it again afterwards.',
    );
  }
  const stop = async () => {
    await bot.stop();
    await tracing?.close();
  };
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
  await bot.start({
    drop_pending_updates: true,
    onStart: (info) =>
      logger.info(
        { bot: `@${info.username}`, passages: search.passages, model: search.model },
        'document bot polling',
      ),
  });
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
