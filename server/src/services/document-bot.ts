// The document assistant on Telegram (RAG-3, docs/decisions/0021): a grammY bot that answers
// private text messages with the document answerer. Telegram reaches it through the webhook
// (src/http/telegram.ts) in production, or by long polling (scripts/telegram-bot.ts) locally.
// Loaded only when the bot is configured.
import { createHmac } from 'node:crypto';
import { ChatAnthropic } from '@langchain/anthropic';
import { Bot, type Transformer } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import type { Logger } from 'pino';
import type { Clock } from '../clock';
import type { AppConfig } from '../config';
import type { TelegramDoor } from '../http/telegram';
import { ANTHROPIC_API_URL } from './create-assistant';
import {
  ANSWER_MAX_TOKENS,
  ANSWER_TIMEOUT_MS,
  createDocumentAnswerer,
  MAX_QUESTION_CHARS,
  type DocumentAnswerer,
} from './document-answers';
import type { DocumentSearch } from './document-search';
import type { Tracing } from './tracing';

export const WELCOME =
  "Hi! I answer questions about Parsec Bank's public documents: fees, transfers, security, " +
  'privacy, support and more. Parsec Bank is a fictional bank in a demonstration app, and I ' +
  "can't see any account.\n\nTry: “What does a transfer cost?” or “How long is a passcode valid?”" +
  `\n\nQuestions up to ${MAX_QUESTION_CHARS} characters, 10 an hour.`;
export const TEXT_ONLY = 'Please send your question as a text message.';

export function createDocumentBot(deps: {
  token: string;
  answerer: DocumentAnswerer;
  logger: Logger;
  /** Known in advance in tests, so the bot never asks Telegram who it is. */
  botInfo?: BotFullInfo;
  /** Tests only: sees every call to Telegram's API instead of sending it. */
  transformer?: Transformer;
}): Bot {
  const bot = new Bot(deps.token, deps.botInfo && { botInfo: deps.botInfo });
  if (deps.transformer) bot.api.config.use(deps.transformer);
  // Private chats only: in a group the bot would answer everyone's messages.
  const chats = bot.chatType('private');
  chats.command(['start', 'help'], (ctx) => ctx.reply(WELCOME));
  chats.on('message:text', async (ctx) => {
    await ctx.replyWithChatAction('typing');
    const { text } = await deps.answerer.answer(ctx.message.text, String(ctx.chat.id));
    await ctx.reply(text, { link_preview_options: { is_disabled: true } });
  });
  chats.on('message', (ctx) => ctx.reply(TEXT_ONLY));
  bot.catch(({ error }) => {
    deps.logger.warn({ kind: (error as Error).name }, 'telegram update failed');
  });
  return bot;
}

/** ChatAnthropic's thinking setting. */
type ThinkingSetting = NonNullable<ConstructorParameters<typeof ChatAnthropic>[0]>['thinking'];

/**
 * Thinking off, in the form the model accepts: Claude Sonnet 5.5 rejects `disabled` and turns
 * thinking off with `between_tools` (accepted at effort high or below, its default); the other
 * models take `disabled`.
 */
export function noThinking(model: string): ThinkingSetting {
  return model.startsWith('claude-sonnet-5-5') ? { type: 'between_tools' } : { type: 'disabled' };
}

/**
 * The answerer with the assistant's model: no thinking, a short answer, one retry. One per
 * server, shared by the Telegram bot and the web app's visitor chat, so their day's answers are
 * counted together.
 */
export function documentAnswerer(
  config: Pick<AppConfig, 'assistant' | 'telegram' | 'passcodeSecret'>,
  deps: { search: DocumentSearch; clock: Clock; logger: Logger; tracing?: Tracing },
): DocumentAnswerer {
  if (!config.assistant) {
    throw new Error("The document answerer needs the assistant's model");
  }
  const model = new ChatAnthropic({
    model: config.assistant.model,
    apiKey: config.assistant.apiKey,
    anthropicApiUrl: ANTHROPIC_API_URL,
    maxTokens: ANSWER_MAX_TOKENS,
    thinking: noThinking(config.assistant.model),
    maxRetries: 1,
    clientOptions: { timeout: ANSWER_TIMEOUT_MS },
  });
  return createDocumentAnswerer({
    ...deps,
    model,
    // Keys the hash of an asker's id in logs and traces: the webhook secret, as before the web
    // door existed, so a Telegram chat's hash stays the same; without the bot, a key derived from
    // the passcode secret for this use only, so it never keys anything the passcodes do.
    idKey:
      config.telegram?.webhookSecret ??
      createHmac('sha256', config.passcodeSecret).update('document-asker').digest('hex'),
  });
}

/**
 * The webhook's door around `bot`. Telegram is asked who the bot is in the background, so a slow
 * or unreachable Telegram never holds up or stops the server's start; a failure is logged by its
 * kind only (a network error's message carries the token in its URL) and asked again on the
 * next update.
 */
export function telegramDoor(bot: Bot, secret: string, logger: Logger): TelegramDoor {
  let ready: Promise<void> | undefined;
  const init = () =>
    (ready ??= bot.init().catch((error: unknown) => {
      ready = undefined;
      throw error;
    }));
  init().catch((error: unknown) => {
    logger.warn(
      { kind: (error as Error).name },
      'telegram not reached at start-up; asked again on the next update',
    );
  });
  return {
    secret,
    async handle(update) {
      await init();
      await bot.handleUpdate(update as Parameters<Bot['handleUpdate']>[0]);
    },
  };
}

/** The server's Telegram door: the document bot behind the webhook's secret. */
export function buildTelegramDoor(
  telegram: NonNullable<AppConfig['telegram']>,
  deps: { answerer: DocumentAnswerer; logger: Logger },
): TelegramDoor {
  const bot = createDocumentBot({
    token: telegram.botToken,
    answerer: deps.answerer,
    logger: deps.logger,
  });
  return telegramDoor(bot, telegram.webhookSecret, deps.logger);
}
