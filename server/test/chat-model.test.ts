// CB-2: with a model service configured, the help chat's replies come from a language model. Every
// call here goes to a fake `fetch` that speaks OpenAI's Chat Completions protocol, never the network.
import { describe, expect, it } from '@jest/globals';
import request from 'supertest';
import type { components } from '../../api/generated/schema';
import { ConfigError, loadConfig } from '../src/config';
import { createLogger } from '../src/logger';
import { cannedReplier } from '../src/services/chat';
import { CHAT_INSTRUCTIONS, createModelReplier } from '../src/services/chat-model';
import { createReplier } from '../src/services/create-replier';
import { buildTestHarness, TEST_SECRETS } from './support/app';
import { bearer, CHAT, storedUserWithToken } from './support/auth';

type ChatEvent = components['schemas']['ChatEvent'];

const KEY = TEST_SECRETS.LLM_API_KEY;
const SETTINGS = { apiUrl: 'https://models.example.com/v1', model: 'a-small-model', apiKey: KEY };
const QUESTION = 'Is a transfer to a friend instant?';

/** One Chat Completions stream chunk carrying `content`. */
const chunk = (content: string) =>
  `data: ${JSON.stringify({
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 1,
    model: SETTINGS.model,
    choices: [{ index: 0, delta: { content }, finish_reason: null }],
  })}\n\n`;

/** A last chunk with no delta, as some services send. */
const lastChunk = `data: ${JSON.stringify({
  id: 'c1',
  object: 'chat.completion.chunk',
  created: 1,
  model: SETTINGS.model,
  choices: [{ index: 0, finish_reason: 'stop' }],
})}\n\n`;

/**
 * A 200 event stream of these pieces, then the end: closed, a broken connection (raised only once
 * the pieces have been read, or the queued ones would be dropped), or silence with the connection
 * left open.
 */
function streamed(pieces: string[], { then = 'close' }: { then?: 'close' | 'fail' | 'hang' } = {}) {
  const queue = [...pieces];
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const piece = queue.shift();
      if (piece !== undefined) controller.enqueue(new TextEncoder().encode(piece));
      else if (then === 'fail') controller.error(new Error('connection reset'));
      else if (then === 'hang') return new Promise<void>(() => undefined);
      else controller.close();
      return undefined;
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

/** A fake fetch that gives `answer` and keeps every request it was given. */
function fakeService(answer: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return answer();
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

/** How long the fake service may go quiet in these tests (the server's own is 20 s). */
const IDLE_MS = 50;

/** A signed-in app whose chat replies through the fake service, with every log line kept. */
async function modelApp(answer: () => Response) {
  const lines: string[] = [];
  const logger = createLogger('trace', { write: (line: string) => void lines.push(line) });
  const service = fakeService(answer);
  const h = buildTestHarness({
    logger,
    replier: createModelReplier(SETTINGS, { logger, fetch: service.fetch, idleMs: IDLE_MS }),
  });
  const { token } = await storedUserWithToken(h);
  const ask = (body: Record<string, unknown>) =>
    request(h.app).post(CHAT).set(bearer(token)).send(body);
  return { ask, calls: service.calls, lines };
}

function eventsOf(res: request.Response): ChatEvent[] {
  return res.text
    .slice(0, -2)
    .split('\n\n')
    .map((piece) => JSON.parse(piece.slice('data: '.length)) as ChatEvent);
}

describe('[CB-2] sendChatMessage with a model service', () => {
  it("[CB-2] sends the instructions and the conversation from its first question, and streams the model's words back", async () => {
    const { ask, calls } = await modelApp(() =>
      streamed([
        chunk(''),
        chunk('Yes, '),
        chunk(''),
        chunk('at once.'),
        lastChunk,
        'data: [DONE]\n\n',
      ]),
    );

    const res = await ask({
      message: QUESTION,
      // Cut to its newest messages, a history can start with a reply.
      history: [
        { role: 'assistant', content: 'the end of an older reply' },
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How can I help?' },
      ],
    });

    expect(res.status).toBe(200);
    expect(eventsOf(res)).toEqual([
      { type: 'delta', text: 'Yes, ' },
      { type: 'delta', text: 'at once.' },
      { type: 'done' },
    ]);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe(`${SETTINGS.apiUrl}/chat/completions`);
    expect(new Headers(call?.init.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(call?.init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ model: SETTINGS.model, stream: true });
    expect(body.messages).toEqual([
      { role: 'system', content: CHAT_INSTRUCTIONS },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello! How can I help?' },
      { role: 'user', content: QUESTION },
    ]);
  });

  it('[CB-2] answers 503 when the service fails, writes nothing or goes quiet before the first word; no log line shows the key or the question', async () => {
    // An error answer that echoes what it was sent, as some services do.
    const echoing = await modelApp(() =>
      Response.json(
        { error: { message: `cannot answer "${QUESTION}" for key ${KEY}` } },
        { status: 500 },
      ),
    );
    const silent = await modelApp(() => streamed([chunk(''), 'data: [DONE]\n\n']));
    const unreachable = await modelApp(() => {
      throw new TypeError(`fetch failed for ${KEY}`);
    });
    const quiet = await modelApp(() => streamed([chunk('')], { then: 'hang' }));

    for (const { ask, lines } of [echoing, silent, unreachable, quiet]) {
      const res = await ask({ message: QUESTION });

      expect(res.status).toBe(503);
      expect(res.body).toEqual({
        type: 'about:blank',
        title: 'The chat is unavailable',
        status: 503,
        code: 'CHAT_UNAVAILABLE',
      });
      const logged = lines.join('');
      expect(logged).not.toContain(KEY);
      expect(logged).not.toContain(QUESTION);
    }
    const warning = echoing.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(warning).toContainEqual(
      expect.objectContaining({ msg: 'chat model call failed', status: 500 }),
    );
    expect(quiet.lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toContainEqual(
      expect.objectContaining({ msg: 'chat model call failed', kind: 'ReplyStalledError' }),
    );
  });

  it('[CB-2] a failure or a stall after the first words ends the stream with an error event', async () => {
    for (const then of ['fail', 'hang'] as const) {
      const { ask } = await modelApp(() => streamed([chunk('We never ')], { then }));

      const res = await ask({ message: QUESTION });

      expect(res.status).toBe(200);
      expect(eventsOf(res)).toEqual([
        { type: 'delta', text: 'We never ' },
        { type: 'error', code: 'CHAT_UNAVAILABLE' },
      ]);
    }
  });

  it('[CB-2] CHAT_REPLIER=llm without its address, model or key stops the start; with them it builds the model replier, and logs hide the key', () => {
    const env = (overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
      JWT_SECRET: TEST_SECRETS.JWT_SECRET,
      PASSCODE_SECRET: TEST_SECRETS.PASSCODE_SECRET,
      CHAT_REPLIER: 'llm',
      ...overrides,
    });
    const problemsOf = (variables: NodeJS.ProcessEnv): string[] => {
      try {
        loadConfig(variables);
        return [];
      } catch (error) {
        if (error instanceof ConfigError) return error.problems;
        throw error;
      }
    };
    const complete = { LLM_API_URL: SETTINGS.apiUrl, LLM_MODEL: SETTINGS.model, LLM_API_KEY: KEY };

    expect(problemsOf(env({}))).toEqual([
      expect.stringContaining('LLM_API_URL must be set'),
      expect.stringContaining('LLM_MODEL must be set'),
      expect.stringContaining('LLM_API_KEY must be set'),
    ]);
    expect(
      problemsOf(
        env({
          ...complete,
          NODE_ENV: 'production',
          CORS_ORIGIN: 'https://bank.example.com',
          LLM_API_URL: 'http://models.example.com/v1',
        }),
      ),
    ).toEqual(['LLM_API_URL must use https in production']);
    expect(problemsOf(env({ ...complete, CHAT_REPLIER: 'gpt' }))).toEqual([
      'CHAT_REPLIER must be one of canned, llm, assistant',
    ]);
    // A key in the address's query or credentials is refused without being shown.
    for (const address of [
      `https://models.example.com/v1?api-key=${KEY}`,
      `https://user:${KEY}@models.example.com/v1`,
      'not a url',
    ]) {
      const problems = problemsOf(env({ ...complete, LLM_API_URL: address }));
      expect(problems).toEqual([expect.stringContaining('LLM_API_URL must be an http(s) address')]);
      expect(problems.join('')).not.toContain(KEY);
    }

    const lines: string[] = [];
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    const config = loadConfig(env(complete));
    logger.info({ config }, 'the configuration');

    expect(config.llm).toEqual(SETTINGS);
    expect(createReplier(config, logger)).not.toBe(cannedReplier);
    expect(createReplier(loadConfig(env({ CHAT_REPLIER: undefined })), logger)).toBe(cannedReplier);
    expect(lines.join('')).not.toContain(KEY);
    expect(
      (JSON.parse(lines[0] ?? '{}') as { config: { llm: { apiKey: string } } }).config.llm.apiKey,
    ).toBe('[Redacted]');
  });
});
