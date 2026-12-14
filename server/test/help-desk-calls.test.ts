// VC-1, VC-2: video calls to the help desk (docs/decisions/0024), POST /api/v1/calls. Meeting
// tokens are checked with the public half of a test key pair; nothing reaches JaaS or an email
// service: the help desk's notice lands in the outbox, or in a fake fetch for Resend.
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from '@jest/globals';
import { decodeProtectedHeader, errors, jwtVerify } from 'jose';
import request from 'supertest';
import { createApp } from '../src/app';
import { ConfigError, loadConfig, RESEND_API_URL } from '../src/config';
import { CALL_LIMIT, CALL_WINDOW_MS } from '../src/http/rate-limits';
import { createLogger } from '../src/logger';
import type { Mailer } from '../src/mail/mailer';
import { MailerError, ResendMailer } from '../src/mail/resend';
import { MEETING_DOMAIN, MEETING_TOKEN_TTL_SECONDS } from '../src/services/help-desk-calls';
import { buildTestHarness, TEST_SECRETS, type TestAppOptions } from './support/app';
import { bearer, storedUserWithToken, tokenFor } from './support/auth';
import {
  CALLS,
  HELP_DESK,
  TEST_APP_ID,
  TEST_JAAS_KEYS,
  TEST_KEY_ID,
  testCallSettings,
} from './support/calls';

const DANA = 'dana@example.com';
const ELI = 'eli@example.com';
const NO_FEATURES = {
  livestreaming: false,
  recording: false,
  transcription: false,
  'outbound-call': false,
};

/** An app with calls on, its log lines kept. */
function callApp(options: TestAppOptions = {}) {
  const lines: string[] = [];
  const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
  const h = buildTestHarness({ logger, config: { calls: testCallSettings() }, ...options });
  return { ...h, lines };
}

type Harness = ReturnType<typeof callApp>;

const startCall = (app: Harness['app'], token?: string) => {
  const req = request(app).post(CALLS);
  return token === undefined ? req : req.set(bearer(token));
};

/** The token's claims, if JaaS would accept it: signed by the bank's key, its claims as JaaS reads them. */
async function meetingClaims(h: Harness, token: string) {
  const { payload } = await jwtVerify(token, createPublicKey(TEST_JAAS_KEYS.publicKey), {
    algorithms: ['RS256'],
    audience: 'jitsi',
    issuer: 'chat',
    subject: TEST_APP_ID,
    currentDate: h.clock.now(),
    requiredClaims: ['room', 'iat', 'nbf', 'exp'],
  });
  return payload as typeof payload & {
    room: string;
    context: { user: Record<string, string>; features: Record<string, boolean> };
  };
}

describe('VC-1 a signed-in user starts a video call to the help desk', () => {
  it('[VC-1] a call answers 201 with a new room and a token for that room only, signed with the bank key, valid an hour, not a moderator, naming only the signed-in user', async () => {
    const h = callApp();
    const { token, user } = await storedUserWithToken(h, DANA);

    const res = await startCall(h.app, token);
    const again = await startCall(h.app, token);

    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['appId', 'domain', 'room', 'token']);
    expect(res.body).toMatchObject({ domain: MEETING_DOMAIN, appId: TEST_APP_ID });
    expect(res.body.room).toMatch(/^helpdesk-[0-9a-f]{32}$/);
    expect(again.body.room).not.toBe(res.body.room);
    expect(decodeProtectedHeader(res.body.token)).toEqual({
      alg: 'RS256',
      kid: TEST_KEY_ID,
      typ: 'JWT',
    });
    const claims = await meetingClaims(h, res.body.token);
    expect(claims.room).toBe(res.body.room);
    expect(claims.exp! - claims.iat!).toBe(MEETING_TOKEN_TTL_SECONDS);
    expect(claims.nbf!).toBeLessThanOrEqual(claims.iat!);
    expect(claims.context).toEqual({
      user: { id: user.id, name: DANA, email: DANA, moderator: 'false' },
      features: NO_FEATURES,
    });
    // An hour later JaaS would refuse it.
    h.clock.advance(MEETING_TOKEN_TTL_SECONDS * 1000 + 1000);
    await expect(meetingClaims(h, res.body.token)).rejects.toBeInstanceOf(errors.JWTExpired);
  });

  it('[VC-1] no sign-in answers 401 and calls not configured answer 503, however often, without counting against the limit; neither emails the help desk', async () => {
    const on = callApp();
    const off = buildTestHarness();
    const { token } = await storedUserWithToken(off, DANA);

    const anonymous = await startCall(on.app);
    const forged = await startCall(on.app, 'not-a-jwt');
    const unconfigured = await startCall(off.app, token);
    // Calls off never count against the hourly limit.
    const more = [];
    for (let n = 0; n < CALL_LIMIT + 1; n += 1) more.push((await startCall(off.app, token)).status);

    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe('UNAUTHORIZED');
    expect(forged.status).toBe(401);
    expect(unconfigured.status).toBe(503);
    expect(unconfigured.body.code).toBe('CALLS_UNAVAILABLE');
    expect(more).toEqual(Array(CALL_LIMIT + 1).fill(503));
    expect(on.outbox.calls).toEqual([]);
    expect(off.outbox.calls).toEqual([]);
  });

  it("[VC-1] an account's 6th call in an hour answers 429 with Retry-After, another account still calls, and an hour later it may call again", async () => {
    const h = callApp();
    const dana = await storedUserWithToken(h, DANA);
    const eli = await storedUserWithToken(h, ELI);

    for (let n = 0; n < CALL_LIMIT; n += 1) {
      expect((await startCall(h.app, dana.token)).status).toBe(201);
    }
    const limited = await startCall(h.app, dana.token);
    const other = await startCall(h.app, eli.token);

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(other.status).toBe(201);
    expect(h.outbox.calls).toHaveLength(CALL_LIMIT + 1);
    h.clock.advance(CALL_WINDOW_MS + 1000);
    // Her first token has expired too, so she signs in again.
    expect((await startCall(h.app, await tokenFor(h, dana.user.id))).status).toBe(201);
  });

  it('[VC-1] the four settings are set together or not at all; a wrong app id, key id, key or address stops start-up without showing the key, and the key is redacted in logs', () => {
    const env = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
      JWT_SECRET: TEST_SECRETS.JWT_SECRET,
      PASSCODE_SECRET: TEST_SECRETS.PASSCODE_SECRET,
      JAAS_APP_ID: TEST_APP_ID,
      JAAS_KEY_ID: TEST_KEY_ID,
      JAAS_PRIVATE_KEY: TEST_JAAS_KEYS.privateKey,
      HELPDESK_EMAIL: 'HelpDesk@Example.com',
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
    const keyBody = TEST_JAAS_KEYS.privateKey.split('\n')[1]!;

    // Read as every setting is: trimmed.
    const pem = TEST_JAAS_KEYS.privateKey.trim();
    expect(loadConfig(env()).calls).toEqual(testCallSettings({ privateKey: pem }));
    // A key kept on one line, its breaks written as \n, is the same key.
    const oneLine = TEST_JAAS_KEYS.privateKey.replace(/\n/g, '\\n');
    expect(loadConfig(env({ JAAS_PRIVATE_KEY: oneLine })).calls?.privateKey).toBe(pem);
    const none = { JAAS_APP_ID: '', JAAS_KEY_ID: '', JAAS_PRIVATE_KEY: '', HELPDESK_EMAIL: '' };
    expect(loadConfig(env(none)).calls).toBeUndefined();
    expect(problemsOf(env({ HELPDESK_EMAIL: '', JAAS_KEY_ID: '' }))).toEqual([
      expect.stringContaining('JAAS_KEY_ID, HELPDESK_EMAIL must be set too'),
    ]);
    expect(problemsOf(env({ JAAS_APP_ID: 'my-app' }))).toEqual([
      expect.stringContaining('JAAS_APP_ID must be the app id'),
      expect.stringContaining('JAAS_KEY_ID must be'),
    ]);
    expect(problemsOf(env({ JAAS_KEY_ID: 'test01' }))).toEqual([
      expect.stringContaining('JAAS_KEY_ID must be'),
    ]);
    expect(problemsOf(env({ HELPDESK_EMAIL: 'help desk' }))).toEqual([
      expect.stringContaining('HELPDESK_EMAIL must be one email address'),
    ]);
    const ecKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    for (const wrongKey of [ecKey, keyBody, TEST_JAAS_KEYS.publicKey]) {
      const problems = problemsOf(env({ JAAS_PRIVATE_KEY: wrongKey }));
      expect(problems).toEqual([expect.stringContaining('JAAS_PRIVATE_KEY must be the RSA')]);
      expect(problems.join('')).not.toContain(wrongKey.split('\n')[1] ?? wrongKey);
    }

    const lines: string[] = [];
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    logger.info({ config: loadConfig(env()) }, 'the configuration');
    expect(lines.join('')).toContain('"privateKey":"[Redacted]"');
    expect(lines.join('')).not.toContain(keyBody);
  });
});

describe('VC-2 the help desk hears of each call by email', () => {
  it("[VC-2] each call emails the help desk once, before the answer, with the caller's email and a link into the same room as a moderator for an hour; no line logs a token", async () => {
    const h = callApp();
    const { token } = await storedUserWithToken(h, DANA);

    const res = await startCall(h.app, token);

    expect(res.status).toBe(201);
    expect(h.outbox.calls).toHaveLength(1);
    const notice = h.outbox.calls[0]!;
    expect(notice.to).toBe(HELP_DESK);
    expect(notice.callerEmail).toBe(DANA);
    const link = new URL(notice.joinUrl);
    expect(`${link.origin}${link.pathname}`).toBe(
      `https://${MEETING_DOMAIN}/${TEST_APP_ID}/${res.body.room}`,
    );
    const helpDeskToken = link.searchParams.get('jwt')!;
    expect(helpDeskToken).not.toBe(res.body.token);
    const claims = await meetingClaims(h, helpDeskToken);
    expect(claims.room).toBe(res.body.room);
    expect(claims.exp! - claims.iat!).toBe(MEETING_TOKEN_TTL_SECONDS);
    expect(claims.context.user).toEqual({
      id: 'help-desk',
      name: 'Parsec Bank help desk',
      email: HELP_DESK,
      moderator: 'true',
    });
    // The answer carries the caller's token only.
    expect(JSON.stringify(res.body)).not.toContain(helpDeskToken);
    for (const secret of [res.body.token as string, helpDeskToken]) {
      expect(h.lines.join('\n')).not.toContain(secret.split('.')[2]!);
    }
  });

  it('[VC-2] a help desk email that fails answers 503 and logs neither the link nor a token, whether the email API refused it or something else broke', async () => {
    const notices: string[] = [];
    const refusing: Mailer = {
      sendPasscode: async () => undefined,
      sendHelpDeskCall: async (message) => {
        notices.push(message.joinUrl);
        throw new MailerError(503, 'answered 503');
      },
    };
    const breaking: Mailer = {
      ...refusing,
      sendHelpDeskCall: async (message) => {
        notices.push(message.joinUrl);
        throw new Error(`could not send ${message.joinUrl}`);
      },
    };
    const h = callApp();
    const { token } = await storedUserWithToken(h, DANA);

    for (const mailer of [refusing, breaking]) {
      const res = await startCall(createApp({ ...h.deps, mailer }), token);
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('CALLS_UNAVAILABLE');
      expect(res.body).not.toHaveProperty('token');
    }

    expect(notices).toHaveLength(2);
    const failures = h.lines.filter((line) => line.includes('help desk call email not sent'));
    expect(failures).toHaveLength(2);
    expect(failures[0]).toContain('"status":503');
    expect(failures[1]).toContain('"type":"Error"');
    for (const joinUrl of notices) {
      expect(h.lines.join('\n')).not.toContain(new URL(joinUrl).searchParams.get('jwt')!);
    }
  });

  it("[VC-2] through Resend, the notice is one POST to /emails from the bank's sender to the help desk, with the caller and the link in the text, and a failure is not retried", async () => {
    const sent: { url: string; body: Record<string, string> }[] = [];
    const post = (async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return Response.json({ id: 'email-id' });
    }) as typeof fetch;
    const from = 'Parsec Bank <codes@mail.example.com>';
    const mailer = new ResendMailer(
      { apiKey: TEST_SECRETS.RESEND_API_KEY, from, apiUrl: RESEND_API_URL },
      post,
    );
    const joinUrl = `https://${MEETING_DOMAIN}/${TEST_APP_ID}/helpdesk-0123?jwt=a.b.c`;

    await mailer.sendHelpDeskCall({ to: HELP_DESK, callerEmail: DANA, joinUrl });

    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`${RESEND_API_URL}/emails`);
    expect(sent[0]!.body).toMatchObject({ from, to: HELP_DESK });
    expect(sent[0]!.body.subject).not.toContain(joinUrl);
    expect(sent[0]!.body.text).toContain(DANA);
    expect(sent[0]!.body.text).toContain(joinUrl);

    // One try only: the caller is waiting, and a retry could send a second link.
    const failing = new ResendMailer(
      { apiKey: TEST_SECRETS.RESEND_API_KEY, from, apiUrl: RESEND_API_URL },
      (async () => {
        sent.push({ url: 'failed', body: {} });
        return new Response(null, { status: 500 });
      }) as typeof fetch,
      async () => undefined,
    );
    await expect(
      failing.sendHelpDeskCall({ to: HELP_DESK, callerEmail: DANA, joinUrl }),
    ).rejects.toBeInstanceOf(MailerError);
    expect(sent).toHaveLength(2);
  });
});
