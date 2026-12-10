// RAG-3: the document bot on Telegram (docs/decisions/0021). Retrieval is real (the committed
// index, the golden questions' vectors), the language model is scripted, and grammY's calls to
// Telegram are caught by a transformer, so nothing leaves the process.
import { afterEach, describe, expect, it } from '@jest/globals';
import { context, propagation, trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-node';
import type { Transformer } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import request from 'supertest';
import { ConfigError, loadConfig } from '../src/config';
import { TELEGRAM_SECRET_HEADER, TELEGRAM_WEBHOOK_PATH } from '../src/http/telegram';
import { createLogger } from '../src/logger';
import {
  ANSWER_INSTRUCTIONS,
  ANSWERS_PER_DAY,
  createDocumentAnswerer,
  MAX_QUESTION_CHARS,
  QUESTIONS_PER_CHAT_PER_HOUR,
  REPLIES,
  withSources,
} from '../src/services/document-answers';
import { Document } from '@langchain/core/documents';
import type { DocumentSearch } from '../src/services/document-search';
import { createDocumentBot, noThinking, telegramDoor } from '../src/services/document-bot';
import { startTracing, type Tracing } from '../src/services/tracing';
import { buildTestHarness, TEST_SECRETS } from './support/app';
import { ManualClock } from './support/clock';
import { COVERED, goldenSearch, OFF_TOPIC } from './support/documents';
import { ScriptedChatModel, type Turn } from './support/scripted-model';

const TOKEN = TEST_SECRETS.TELEGRAM_BOT_TOKEN;
const SECRET = TEST_SECRETS.TELEGRAM_WEBHOOK_SECRET;
const ANSWER = 'Sending money to another Parsec Bank customer is free [1].';
/** Who the bot is, known in advance so it never asks Telegram; only these fields are read. */
const BOT_INFO = {
  id: 1,
  is_bot: true,
  first_name: 'Parsec Bank Docs',
  username: 'parsec_docs_bot',
} as BotFullInfo;

/** An update as Telegram delivers a private text message. */
const update = (text: string, chatId = 42, id = 1) => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1_765_000_000,
    chat: { id: chatId, type: 'private', first_name: 'Dana' },
    from: { id: chatId, is_bot: false, first_name: 'Dana' },
    text,
  },
});

function answererWith(turns: Turn[], options: { tracing?: Tracing; echo?: string } = {}) {
  const lines: string[] = [];
  const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
  const model = new ScriptedChatModel(turns, options.echo);
  const search = goldenSearch();
  const clock = new ManualClock();
  const answerer = createDocumentAnswerer({
    search,
    model,
    clock,
    logger,
    idKey: SECRET,
    ...(options.tracing && { tracing: options.tracing }),
  });
  return { answerer, model, search, clock, lines };
}

/** The app with the bot behind its webhook; Telegram's API calls are recorded, never sent. */
function botApp(turns: Turn[]) {
  const parts = answererWith(turns);
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  let settle: () => void = () => undefined;
  const replied = new Promise<void>((resolve) => (settle = resolve));
  const transformer = ((_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (method === 'sendMessage') settle();
    return Promise.resolve({ ok: true, result: true });
  }) as Transformer;
  const bot = createDocumentBot({
    token: TOKEN,
    answerer: parts.answerer,
    logger: createLogger('silent'),
    botInfo: BOT_INFO,
    transformer,
  });
  const logger = createLogger('info', { write: (line: string) => void parts.lines.push(line) });
  const { app } = buildTestHarness({
    logger,
    telegram: { secret: SECRET, handle: (u) => bot.handleUpdate(u as never) },
  });
  const post = (body: object, secret: string | null = SECRET) => {
    const call = request(app).post(TELEGRAM_WEBHOOK_PATH).send(body);
    return secret === null ? call : call.set(TELEGRAM_SECRET_HEADER, secret);
  };
  return { ...parts, app, calls, replied, post };
}

describe('[RAG-3] the Telegram webhook', () => {
  it('[RAG-3] a message gets one reply written from the retrieved excerpts, with their sources', async () => {
    const { post, calls, replied, model, search } = botApp([{ say: ANSWER }]);

    const response = await post(update(COVERED));
    await replied;

    expect(response.status).toBe(200);
    expect(response.body).toEqual({});
    expect(search.embedder.asked).toEqual([[COVERED]]);
    expect(calls.map(({ method }) => method)).toEqual(['sendChatAction', 'sendMessage']);
    const sent = calls[1]!.payload;
    expect(sent['chat_id']).toBe(42);
    const text = String(sent['text']);
    expect(text.startsWith(`${ANSWER}\n\nSources:\n• `)).toBe(true);
    expect(text).toMatch(/https:\/\/parsec-bank\.nimni\.uk\/documents\/[a-z-]+#/);
    // The model saw the rules, then the excerpts and the question.
    const [system, human] = model.seen[0]!;
    expect(system!.content).toBe(ANSWER_INSTRUCTIONS);
    expect(String(human!.content)).toMatch(
      /^<excerpts>\n<excerpt n="1" document="[^"]+" section="[^"]+">/,
    );
    expect(String(human!.content).endsWith(`Question: ${COVERED}`)).toBe(true);
  });

  it('[RAG-3] a delivery without the right secret header is refused and nothing is processed; the header is redacted in the request log', async () => {
    const { post, calls, model, search, lines } = botApp([{ say: ANSWER }]);

    expect((await post(update(COVERED), null)).status).toBe(401);
    expect((await post(update(COVERED), `${SECRET.slice(0, -1)}x`)).status).toBe(401);
    expect((await post(update(COVERED), 'short')).status).toBe(401);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(calls).toEqual([]);
    expect(model.seen).toEqual([]);
    expect(search.embedder.asked).toEqual([]);
    expect(lines.join('')).not.toContain(SECRET.slice(0, -1));
    expect(lines.join('')).toContain(`"${TELEGRAM_SECRET_HEADER}":"[Redacted]"`);
  });
});

describe('[RAG-3] answers and limits', () => {
  it('[RAG-3] a question the documents do not cover gets "not covered" without a model call', async () => {
    const { answerer, model } = answererWith([]);

    expect(await answerer.answer(OFF_TOPIC, '42')).toEqual({
      text: REPLIES.notCovered,
      outcome: 'not-covered',
    });
    expect(model.seen).toEqual([]);
  });

  it('[RAG-3] a chat may ask 10 questions an hour and a question may be 500 characters; past either, no search and no model call', async () => {
    const turns = Array.from({ length: QUESTIONS_PER_CHAT_PER_HOUR + 1 }, () => ({ say: ANSWER }));
    const { answerer, model, search, clock } = answererWith(turns);

    const tooLong = await answerer.answer('x'.repeat(MAX_QUESTION_CHARS + 1), '42');
    expect(tooLong).toEqual({ text: REPLIES.tooLong, outcome: 'too-long' });
    expect(search.embedder.asked).toEqual([]);

    for (let i = 0; i < QUESTIONS_PER_CHAT_PER_HOUR; i++) {
      expect((await answerer.answer(COVERED, '42')).outcome).toBe('answered');
    }
    expect(await answerer.answer(COVERED, '42')).toEqual({
      text: REPLIES.chatLimit,
      outcome: 'chat-limit',
    });
    expect(model.seen).toHaveLength(QUESTIONS_PER_CHAT_PER_HOUR);
    expect(search.embedder.asked).toHaveLength(QUESTIONS_PER_CHAT_PER_HOUR);
    // Another chat isn't limited by this one, and an hour later this one may ask again.
    expect((await answerer.answer(COVERED, '43')).outcome).toBe('answered');
    clock.advance(60 * 60_000 + 1);
    expect((await answerer.answer(COVERED, '42')).outcome).not.toBe('chat-limit');
  });

  it('[RAG-3] the bot gives at most 300 answers a day; the next is refused without a model call', async () => {
    const turns = Array.from({ length: ANSWERS_PER_DAY }, () => ({ say: ANSWER }));
    const { answerer, model } = answererWith(turns);
    const chats = ANSWERS_PER_DAY / QUESTIONS_PER_CHAT_PER_HOUR;

    for (let chat = 0; chat < chats; chat++) {
      for (let i = 0; i < QUESTIONS_PER_CHAT_PER_HOUR; i++) {
        await answerer.answer(COVERED, `chat-${chat}`);
      }
    }
    expect(model.seen).toHaveLength(ANSWERS_PER_DAY);
    expect(await answerer.answer(COVERED, 'one-more-chat')).toEqual({
      text: REPLIES.dailyLimit,
      outcome: 'daily-limit',
    });
    expect(model.seen).toHaveLength(ANSWERS_PER_DAY);
  });

  it('[RAG-3] a model failure gets an apology, and no log line carries the question, the token or the secret', async () => {
    const echo = `${COVERED} ${TOKEN} ${SECRET}`;
    const { answerer, lines } = answererWith([{ fail: true }], { echo });

    expect(await answerer.answer(COVERED, '42')).toEqual({
      text: REPLIES.failed,
      outcome: 'failed',
    });
    const logged = lines.join('\n');
    expect(logged).toContain('"outcome":"failed"');
    expect(logged).toContain('"status":529');
    for (const secret of [COVERED, TOKEN, SECRET, '"asker":"42"']) {
      expect(logged).not.toContain(secret);
    }
  });
});

describe('[RAG-3] sources and time limits', () => {
  it('[RAG-3] each source line carries the numbers the answer cites it by, in citation order, once per section', () => {
    const excerpt = (n: number, link: string) =>
      new Document({
        pageContent: `text ${n}`,
        metadata: {
          id: `d#${n}`,
          slug: 'd',
          title: `Doc ${link}`,
          section: `S ${link}`,
          score: 0.5,
          link,
        },
      });
    const excerpts = [excerpt(1, 'a'), excerpt(2, 'a'), excerpt(3, 'b')];

    const text = withSources(
      'Free [3]. Limits apply [1][2]. Free again [3]. Out of range [9].',
      excerpts,
    );

    expect(text).toBe(
      'Free [3]. Limits apply [1][2]. Free again [3]. Out of range [9].\n\nSources:\n' +
        '• [3] Doc b › S b\nb\n' +
        '• [1][2] Doc a › S a\na',
    );
  });

  it('[RAG-3] past the time limit the search is told to stop, and the chat gets the apology', async () => {
    let seen: AbortSignal | undefined;
    const hanging: DocumentSearch = {
      search: (_query, options) =>
        new Promise((_resolve, reject) => {
          seen = options?.signal;
          seen?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    };
    const answerer = createDocumentAnswerer({
      search: hanging,
      model: new ScriptedChatModel([]),
      clock: new ManualClock(),
      logger: createLogger('silent'),
      idKey: SECRET,
      timeoutMs: 50,
    });

    const reply = await answerer.answer(COVERED, '42');

    expect(reply.outcome).toBe('failed');
    expect(seen?.aborted).toBe(true);
  });
});

describe('[RAG-3] Telegram unreachable at start-up', () => {
  it("[RAG-3] a failed first call to Telegram doesn't stop the start or log the token; the next update asks again and is answered", async () => {
    const parts = answererWith([{ say: ANSWER }]);
    const calls: string[] = [];
    let telegramUp = false;
    let settle: () => void = () => undefined;
    const replied = new Promise<void>((resolve) => (settle = resolve));
    const transformer = ((_prev, method) => {
      calls.push(method);
      if (method === 'getMe') {
        if (!telegramUp) {
          // As a network failure reads: the request's URL, token included.
          const error = new Error(`request to https://api.telegram.org/bot${TOKEN}/getMe failed`);
          return Promise.reject(Object.assign(error, { name: 'FetchError' }));
        }
        return Promise.resolve({ ok: true, result: BOT_INFO });
      }
      if (method === 'sendMessage') settle();
      return Promise.resolve({ ok: true, result: true });
    }) as Transformer;
    const logger = createLogger('info', { write: (line: string) => void parts.lines.push(line) });
    const bot = createDocumentBot({ token: TOKEN, answerer: parts.answerer, logger, transformer });

    const door = telegramDoor(bot, SECRET, logger);
    await new Promise((resolve) => setImmediate(resolve));

    expect(calls).toEqual(['getMe']);
    const logged = parts.lines.join('\n');
    expect(logged).toContain('telegram not reached at start-up');
    expect(logged).toContain('"kind":"FetchError"');
    expect(logged).not.toContain(TOKEN);

    telegramUp = true;
    const { app } = buildTestHarness({ logger, telegram: door });
    const response = await request(app)
      .post(TELEGRAM_WEBHOOK_PATH)
      .set(TELEGRAM_SECRET_HEADER, SECRET)
      .send(update(COVERED));
    expect(response.status).toBe(200);
    await replied;
    expect(calls).toEqual(['getMe', 'getMe', 'sendChatAction', 'sendMessage']);
  });
});

describe('[RAG-3] traces', () => {
  afterEach(() => {
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it('[RAG-3] with tracing configured an answer is one trace: the retrieval with its passages, then the generation, under a hashed chat id', async () => {
    const exporter = new InMemorySpanExporter();
    const tracing = startTracing(
      {
        publicKey: 'pk-lf-test-only',
        secretKey: TEST_SECRETS.LANGFUSE_SECRET_KEY,
        baseUrl: 'https://cloud.langfuse.com',
      },
      exporter,
    )!;
    const { answerer } = answererWith([{ say: ANSWER }], { tracing });

    expect((await answerer.answer(COVERED, '42')).outcome).toBe('answered');
    await tracing.flush();
    const spans = exporter.getFinishedSpans();
    await tracing.close();

    expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(1);
    const types = spans.map((span) => span.attributes['langfuse.observation.type']);
    expect(types).toContain('generation');
    // Langfuse records the retriever as a span named after it: the question in, the passages out.
    const retrieval = spans.find((span) => span.name === 'DocumentRetriever');
    expect(String(retrieval?.attributes['langfuse.observation.input'])).toContain(COVERED);
    expect(String(retrieval?.attributes['langfuse.observation.output'])).toContain('"score"');
    expect(spans.some((span) => span.name === 'document-answer')).toBe(true);
    const users = [...new Set(spans.map((span) => span.attributes['user.id']).filter(Boolean))];
    expect(users).toHaveLength(1);
    expect(users[0]).toMatch(/^tg-[0-9a-f]{16}$/);
    expect(JSON.stringify(spans.map((span) => span.attributes))).toContain(COVERED);
  });
});

describe('[RAG-3] settings', () => {
  const env = (extra: Record<string, string>) => ({
    JWT_SECRET: TEST_SECRETS.JWT_SECRET,
    PASSCODE_SECRET: TEST_SECRETS.PASSCODE_SECRET,
    DOCUMENT_SEARCH: 'on',
    EMBEDDING_MODEL: 'an-embedding-model',
    EMBEDDING_API_KEY: TEST_SECRETS.EMBEDDING_API_KEY,
    CHAT_REPLIER: 'assistant',
    LLM_MODEL: 'a-small-model',
    LLM_API_KEY: TEST_SECRETS.LLM_API_KEY,
    ...extra,
  });
  const problemsOf = (values: Record<string, string>): string[] => {
    try {
      loadConfig(values);
      return [];
    } catch (error) {
      return (error as ConfigError).problems;
    }
  };

  it('[RAG-3] the token needs its secret and the assistant model, values are checked without being shown, and both are redacted in logs', () => {
    expect(problemsOf(env({ TELEGRAM_BOT_TOKEN: TOKEN }))).toEqual([
      expect.stringContaining('TELEGRAM_WEBHOOK_SECRET must be set too'),
    ]);
    expect(problemsOf(env({ TELEGRAM_WEBHOOK_SECRET: SECRET }))).toEqual([
      expect.stringContaining('TELEGRAM_BOT_TOKEN must be set too'),
    ]);
    const canned = problemsOf(
      env({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET, CHAT_REPLIER: 'canned' }),
    );
    expect(canned).toEqual([
      expect.stringContaining('TELEGRAM_BOT_TOKEN needs CHAT_REPLIER=assistant'),
    ]);
    const malformed = problemsOf(
      env({
        TELEGRAM_BOT_TOKEN: 'not-a-token',
        TELEGRAM_WEBHOOK_SECRET: 'has spaces and is short',
      }),
    );
    expect(malformed).toHaveLength(2);
    expect(malformed.join('')).not.toContain('not-a-token');
    expect(malformed.join('')).not.toContain('has spaces');
    // With the search off, neither is read.
    expect(
      loadConfig(env({ DOCUMENT_SEARCH: 'off', TELEGRAM_BOT_TOKEN: TOKEN })).telegram,
    ).toBeUndefined();

    const lines: string[] = [];
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    const config = loadConfig(env({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET }));
    logger.info({ config }, 'the configuration');

    expect(config.telegram).toEqual({ botToken: TOKEN, webhookSecret: SECRET });
    expect(lines.join('')).not.toContain(TOKEN);
    expect(lines.join('')).not.toContain(SECRET);
  });

  it('[RAG-3] the answerer turns thinking off in the form its model accepts: between_tools on Claude Sonnet 5.5, which rejects disabled; disabled on the others', () => {
    expect(noThinking('claude-sonnet-5-5')).toEqual({ type: 'between_tools' });
    expect(noThinking('claude-haiku-5-5')).toEqual({ type: 'disabled' });
    expect(noThinking('claude-sonnet-5')).toEqual({ type: 'disabled' });
  });
});
