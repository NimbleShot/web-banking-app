// RAG-7: the web app's visitor chat (docs/decisions/0023), POST /api/v1/documents/questions. The
// answerer is the Telegram bot's, so retrieval is real (the committed index, the golden
// questions' vectors) and the language model is scripted; nothing leaves the process.
import { describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createLogger } from '../src/logger';
import { DOCUMENT_QUESTION_LIMIT } from '../src/http/rate-limits';
import { ANSWERS_PER_DAY, createDocumentAnswerer, REPLIES } from '../src/services/document-answers';
import type { Tracing } from '../src/services/tracing';
import { buildTestHarness, TEST_SECRETS } from './support/app';
import { ManualClock } from './support/clock';
import { COVERED, goldenSearch, OFF_TOPIC } from './support/documents';
import { ScriptedChatModel, type Turn } from './support/scripted-model';

const QUESTIONS = '/api/v1/documents/questions';
const ANSWER = 'Sending money to another Parsec Bank customer is free [1].';
const SITE = 'https://parsec-bank.nimni.uk/documents/';

/** The app with the visitor chat; `trustProxy: 1` lets a test pick the client's address. */
function visitorApp(turns: Turn[], options: { echo?: string } = {}) {
  const lines: string[] = [];
  const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
  const model = new ScriptedChatModel(turns, options.echo);
  const search = goldenSearch();
  const traced: { userId: string; sessionId: string }[] = [];
  const tracing = {
    handlersFor: (user: { userId: string }, run: { sessionId: string }) => {
      traced.push({ userId: user.userId, sessionId: run.sessionId });
      return [];
    },
  } as unknown as Tracing;
  const clock = new ManualClock();
  const answerer = createDocumentAnswerer({
    search,
    model,
    clock,
    logger,
    idKey: TEST_SECRETS.TELEGRAM_WEBHOOK_SECRET,
    tracing,
  });
  const h = buildTestHarness({ documents: answerer, logger, config: { trustProxy: 1 } });
  // Proxies also name the client in headers of their own; the made-up one stands for them.
  const ask = (question: unknown, address = '203.0.113.7') =>
    request(h.app)
      .post(QUESTIONS)
      .set('X-Forwarded-For', address)
      .set('X-Some-Proxy-Client-Address', address)
      .send({ question });
  // The limiter's clock and the answerer's move together, as the server's one clock does.
  const advance = (ms: number) => {
    h.clock.advance(ms);
    clock.advance(ms);
  };
  return { ...h, answerer, model, search, lines, traced, ask, advance };
}

describe('the visitor chat (RAG-7)', () => {
  it('[RAG-7] a covered question is answered from the documents with numbered sources linking the site; a token changes nothing', async () => {
    const v = visitorApp([{ say: ANSWER }, { say: ANSWER }]);

    const plain = await v.ask(COVERED);
    const withToken = await request(v.app)
      .post(QUESTIONS)
      .set('Authorization', 'Bearer not-a-jwt')
      .send({ question: COVERED });

    expect(plain.status).toBe(200);
    expect(plain.body.answer).toMatch(/^Sending money .* free \[1\]\.\n\nSources:\n• \[1\] /);
    expect(plain.body.answer).toContain(SITE);
    expect(withToken.status).toBe(200);
    expect(withToken.body.answer).toBe(plain.body.answer);
    // The model saw the passages and the question, and nothing about any account.
    expect(String(v.model.seen[0]!.at(-1)!.content)).toContain('<excerpt n="1"');
    expect(v.model.bound).toEqual([]);
  });

  it('[RAG-7] an off-topic question gets the fixed answer and the model is never called', async () => {
    const v = visitorApp([]);

    const res = await v.ask(OFF_TOPIC);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ answer: REPLIES.notCovered });
    expect(v.model.seen).toHaveLength(0);
  });

  it('[RAG-7] a question over 500 characters, an empty one or only spaces answers 400 and nothing is embedded', async () => {
    const v = visitorApp([]);

    const answers = [
      await v.ask('a'.repeat(501)),
      await v.ask(''),
      await v.ask('   '),
      await v.ask(7),
    ];

    expect(answers.map((r) => r.status)).toEqual([400, 400, 400, 400]);
    for (const r of answers) expect(r.body.code).toBe('VALIDATION_FAILED');
    expect(v.search.embedder.asked).toEqual([]);
    expect(v.model.seen).toHaveLength(0);
  });

  it('[RAG-7] the 11th question in an hour from one address answers 429 with Retry-After, while another address is still answered', async () => {
    const v = visitorApp([]);

    for (let i = 0; i < DOCUMENT_QUESTION_LIMIT; i++) {
      expect((await v.ask(OFF_TOPIC)).status).toBe(200);
    }
    const refused = await v.ask(OFF_TOPIC);
    const other = await v.ask(OFF_TOPIC, '198.51.100.9');
    v.advance(60 * 60 * 1000 + 1);
    const later = await v.ask(OFF_TOPIC);

    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('RATE_LIMITED');
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(other.status).toBe(200);
    expect(later.status).toBe(200);
  });

  it("[RAG-7] a model failure answers 503 with none of the provider's text, and the log keeps neither the question nor the address", async () => {
    const question = `${COVERED} my-own-words-xyz`;
    const v = visitorApp([{ fail: true }, { fail: true }], { echo: `upstream said ${question}` });

    const res = await v.ask(question);

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('CHAT_UNAVAILABLE');
    expect(res.text).not.toContain('upstream');
    expect(res.text).not.toContain('my-own-words-xyz');
    const answerLines = v.lines.filter((line) => line.includes('"msg":"document question"'));
    expect(answerLines).toHaveLength(1);
    expect(answerLines[0]).toMatch(/"asker":"web-[0-9a-f]{16}"/);
    expect(answerLines[0]).not.toContain('203.0.113.7');
    // No line names the address: not the answer's, and not the request's (its client address,
    // its connection's, or the forwarded header).
    expect(v.lines.some((line) => line.includes('"url":"/api/v1/documents/questions"'))).toBe(true);
    for (const line of v.lines) {
      expect(line).not.toContain('my-own-words-xyz');
      expect(line).not.toContain('upstream');
      expect(line).not.toContain('203.0.113.7');
    }
    // The trace knows the asker only by the same hash, in a web session.
    expect(v.traced).toEqual([
      {
        userId: expect.stringMatching(/^web-[0-9a-f]{16}$/),
        sessionId: expect.stringMatching(/^web:web-/),
      },
    ]);
    expect(JSON.stringify(v.traced)).not.toContain('203.0.113.7');
  });

  it('[RAG-7] with document search off the operation answers 503', async () => {
    const h = buildTestHarness();

    const res = await request(h.app).post(QUESTIONS).send({ question: COVERED });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('CHAT_UNAVAILABLE');
  });

  it("[RAG-7] the Telegram bot's answers and the visitor chat's share one daily cap", async () => {
    const v = visitorApp(Array.from({ length: ANSWERS_PER_DAY + 1 }, () => ({ say: ANSWER })));

    for (let i = 0; i < ANSWERS_PER_DAY; i++) {
      const { outcome } = await v.answerer.answer(COVERED, `chat-${i}`, 'telegram');
      expect(outcome).toBe('answered');
    }
    const res = await v.ask(COVERED);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ answer: REPLIES.dailyLimit });
    expect(v.model.seen).toHaveLength(ANSWERS_PER_DAY);
  });

  it('[RAG-7] questions refused at the daily cap use none of it: the cap reopens a day after its answers, though as many questions were refused since', async () => {
    const v = visitorApp(Array.from({ length: ANSWERS_PER_DAY + 1 }, () => ({ say: ANSWER })));
    for (let i = 0; i < ANSWERS_PER_DAY; i++) await v.answerer.answer(COVERED, `chat-${i}`);

    // An hour later, as many questions again, all refused.
    v.advance(60 * 60 * 1000);
    for (let i = 0; i < ANSWERS_PER_DAY; i++) {
      const { outcome } = await v.answerer.answer(COVERED, `late-${i}`);
      expect(outcome).toBe('daily-limit');
    }
    // A day after the answers, the cap is open again, though the refusals are younger than a day.
    v.advance(23 * 60 * 60 * 1000);
    v.advance(1);
    const reopened = await v.ask(COVERED);

    expect(reopened.status).toBe(200);
    expect(reopened.body.answer).toMatch(/^Sending money/);
  });
});
