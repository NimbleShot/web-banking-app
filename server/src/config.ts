// Configuration, read once from environment variables at start-up (docs/decisions/0009).
// Every variable is listed in server/.env.example.
import { createPrivateKey } from 'node:crypto';
import { isIP } from 'node:net';

const NODE_ENVS = ['development', 'test', 'production'] as const;
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];
export type LogLevel = (typeof LOG_LEVELS)[number];
/** How passcodes are sent: kept in memory (tests and development), or emailed through Resend. */
const MAILERS = ['outbox', 'resend'] as const;
export type MailerKind = (typeof MAILERS)[number];
/**
 * Who writes the help chat's replies: the fixed answers, a language model service (CB-2), or the
 * assistant that reads the user's own account (AI-1, docs/decisions/0020).
 */
const CHAT_REPLIERS = ['canned', 'llm', 'assistant'] as const;
export type ChatReplierKind = (typeof CHAT_REPLIERS)[number];

/** The front end's origin outside production when CORS_ORIGIN is unset: the Vite dev server. */
export const DEV_CORS_ORIGIN = 'http://localhost:5173';

/** Resend's API when RESEND_API_URL is unset (DP-1). */
export const RESEND_API_URL = 'https://api.resend.com';
/** Langfuse's EU cloud when LANGFUSE_BASE_URL is unset (AI-4, docs/decisions/0020). */
export const LANGFUSE_BASE_URL = 'https://cloud.langfuse.com';
/** The embedding service when EMBEDDING_API_URL is unset (docs/decisions/0021). */
export const OPENAI_API_URL = 'https://api.openai.com/v1';

/** The shortest secret accepted, in UTF-8 bytes (docs/decisions/0010). */
export const MIN_SECRET_BYTES = 32;

/** Telegram accepts only letters, digits, "_" and "-" in a webhook secret. */
export const GENERATE_WEBHOOK_SECRET = `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`;
/** The command the start-up errors (and server/.env.example) give for making a secret. */
export const GENERATE_SECRET = `node -p "require('node:crypto').randomBytes(${MIN_SECRET_BYTES}).toString('base64')"`;

export type AppConfig = {
  port: number;
  /** The address the server listens on: LISTEN_HOST, or `defaultListenHost` without it (DP-3). */
  listenHost: string;
  nodeEnv: NodeEnv;
  logLevel: LogLevel;
  /** The one origin allowed to call the API from a browser (SEC-3). */
  corsOrigin: string;
  /** How passcodes are sent; `outbox` keeps them in memory and is refused in production (SEC-5.d). */
  mailer: MailerKind;
  /** Resend's settings, set exactly when `mailer` is `resend` (DP-1). The key is redacted in logs. */
  resend?: { apiKey: string; from: string; apiUrl: string };
  /** Signs and verifies access tokens (HS256); at least 32 bytes. */
  jwtSecret: string;
  /** Keys the passcode HMACs; at least 32 bytes. */
  passcodeSecret: string;
  /** Who writes the help chat's replies; `canned` (the default) never calls a paid service. */
  chatReplier: ChatReplierKind;
  /**
   * The model service's settings, set exactly when `chatReplier` is `llm` (docs/decisions/0019).
   * The key is redacted in logs.
   */
  llm?: { apiUrl: string; model: string; apiKey: string };
  /**
   * The assistant's model and key at the provider's own API, set exactly when `chatReplier` is
   * `assistant` (docs/decisions/0020). The key is redacted in logs.
   */
  assistant?: { model: string; apiKey: string };
  /**
   * Where the assistant's runs are traced (AI-4, docs/decisions/0020), set exactly when both
   * Langfuse keys are. The secret key is redacted in logs.
   */
  tracing?: { publicKey: string; secretKey: string; baseUrl: string };
  /**
   * The embedding service for the document search (RAG-2, docs/decisions/0021), set exactly when
   * `DOCUMENT_SEARCH=on`. The key is redacted in logs.
   */
  documentSearch?: { apiUrl: string; model: string; apiKey: string };
  /**
   * The document bot on Telegram (RAG-3, docs/decisions/0021), set exactly when the search is on
   * and both Telegram values are set. Both are redacted in logs.
   */
  telegram?: { botToken: string; webhookSecret: string };
  /**
   * Video calls to the help desk through JaaS (VC-1, docs/decisions/0024), set exactly when all
   * four settings are. `privateKey` is PEM text and is redacted in logs.
   */
  calls?: { appId: string; keyId: string; privateKey: string; helpDeskEmail: string };
  /** How many proxies sit in front of the server (Express's `trust proxy`); 0 (the default) trusts none. */
  trustProxy: number;
  /**
   * The MongoDB connection string; unset means in-memory storage, which production refuses
   * (docs/decisions/0013). It can carry a password, so it is redacted in logs and never echoed.
   */
  mongodbUri?: string;
};

/** Thrown when the environment can't configure the server; lists every problem at once. */
export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}

/**
 * CORS_ORIGIN must be exactly what a browser sends as Origin, `https://bank.example.com` or
 * `http://localhost:5173`: a lower-case scheme and host, a port only when it isn't the default,
 * no path and no trailing slash. Anything else would never match, so it is refused.
 */
function corsOriginProblem(value: string): string | undefined {
  let url: URL | undefined;
  try {
    url = new URL(value);
  } catch {
    url = undefined;
  }
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    return `CORS_ORIGIN must be one origin, http(s)://host[:port], such as https://bank.example.com (got "${value}")`;
  }
  if (url.origin === value) return undefined;
  return `CORS_ORIGIN must be exactly an origin such as https://bank.example.com (got "${value}"; did you mean "${url.origin}"?)`;
}

/** One plain email address, `help@example.com`. */
const EMAIL = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;

/** A JaaS app id as its console shows it. */
const JAAS_APP_ID = /^vpaas-magic-cookie-[0-9a-f]+$/;

/** A sender address, `codes@mail.example.com` or `Bank <codes@mail.example.com>`. */
const MAIL_FROM = /^(?:[^<>@]*<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/;

/**
 * RESEND_API_URL and LANGFUSE_BASE_URL are exactly an http(s) origin: no path, query, fragment or
 * credentials, which would break every call. Production takes https only, except a loopback address
 * (a local rehearsal against a fake service), so a key never crosses a network in the clear.
 */
function originProblem(
  name: string,
  value: string,
  example: string,
  nodeEnv: string,
  { showValue = true }: { showValue?: boolean } = {},
): string | undefined {
  let url: URL | undefined;
  try {
    url = new URL(value);
  } catch {
    url = undefined;
  }
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== value) {
    const got = showValue ? ` (got "${value}")` : '';
    return `${name} must be an http(s) origin with no path, such as ${example}${got}`;
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (nodeEnv === 'production' && url.protocol !== 'https:' && !loopback) {
    return `${name} must use https in production`;
  }
  return undefined;
}

/**
 * LLM_API_URL and EMBEDDING_API_URL are addresses OpenAI's API paths are added to, such as
 * `https://api.example.com/v1`: http(s), a path allowed, no query, fragment or credentials.
 * Production takes https only, except a loopback address (a local fake), so the key never
 * crosses a network in the clear.
 */
function apiUrlProblem(
  name: string,
  example: string,
  value: string,
  nodeEnv: string,
): string | undefined {
  let url: URL | undefined;
  try {
    url = new URL(value);
  } catch {
    url = undefined;
  }
  if (
    !url ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== ''
  ) {
    // The value isn't shown: a query or credentials in it can hold a key.
    return `${name} must be an http(s) address with no query, fragment or credentials, such as ${example}`;
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (nodeEnv === 'production' && url.protocol !== 'https:' && !loopback) {
    return `${name} must use https in production`;
  }
  return undefined;
}

/** The problem for a secret that is unset or shorter than MIN_SECRET_BYTES. */
function secretProblem(name: string): string {
  return `${name} must be set to a secret of at least ${MIN_SECRET_BYTES} bytes; generate one with: ${GENERATE_SECRET}`;
}

function oneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}

/**
 * Where the server listens without LISTEN_HOST (DP-3): every interface in production, this machine
 * only otherwise. A host deployed without NODE_ENV=production then can't be reached, so its deploy
 * fails instead of serving the test outbox's passcodes to anyone.
 */
function defaultListenHost(nodeEnv: string): string {
  return nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1';
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const problems: string[] = [];
  // A blank line in .env (`PORT=`) means "not set", for every variable alike.
  const read = (name: string): string | undefined => env[name]?.trim() || undefined;
  /**
   * A secret is required in every environment and must be at least MIN_SECRET_BYTES of UTF-8.
   * Returns it, or records a problem that names the variable and nothing about its value, not
   * even its length, and returns undefined.
   */
  const requireSecret = (name: string): string | undefined => {
    const value = read(name);
    if (value !== undefined && Buffer.byteLength(value, 'utf8') >= MIN_SECRET_BYTES) return value;
    problems.push(secretProblem(name));
    return undefined;
  };

  const rawPort = read('PORT') ?? '3000';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port > 65535) {
    problems.push('PORT must be a whole number from 0 to 65535');
  }

  const nodeEnv = read('NODE_ENV') ?? 'development';
  if (!oneOf(nodeEnv, NODE_ENVS)) problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}`);

  // Set by compose.yaml, where the website reaches a development server from another container
  // (docs/decisions/0025).
  const listenHost = read('LISTEN_HOST') ?? defaultListenHost(nodeEnv);
  if (isIP(listenHost) === 0) {
    problems.push(
      `LISTEN_HOST must be an IP address, such as 0.0.0.0 for every interface (got "${listenHost}")`,
    );
  }

  const logLevel = read('LOG_LEVEL') ?? 'info';
  if (!oneOf(logLevel, LOG_LEVELS)) {
    problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  }

  const rawCorsOrigin = read('CORS_ORIGIN');
  const corsOrigin = rawCorsOrigin ?? DEV_CORS_ORIGIN;
  if (rawCorsOrigin === undefined && nodeEnv === 'production') {
    problems.push("CORS_ORIGIN must be set in production (the front end's origin)");
  } else {
    const problem = corsOriginProblem(corsOrigin);
    if (problem) problems.push(problem);
  }

  // The in-memory outbox is refused in production when the server builds its mailer
  // (src/mail/create-mailer.ts, SEC-5.d), not here: this only checks the value.
  const mailer = read('MAILER') ?? 'outbox';
  if (!oneOf(mailer, MAILERS)) problems.push(`MAILER must be one of ${MAILERS.join(', ')}`);

  // Resend's settings are read only for MAILER=resend; the messages never show the key.
  let resend: AppConfig['resend'];
  if (mailer === 'resend') {
    const apiKey = read('RESEND_API_KEY');
    if (apiKey === undefined) {
      problems.push('RESEND_API_KEY must be set when MAILER=resend (an API key from resend.com)');
    }
    const from = read('MAIL_FROM');
    if (from === undefined || !MAIL_FROM.test(from)) {
      problems.push(
        'MAIL_FROM must be set when MAILER=resend to a sender on a verified domain, such as ' +
          `"Bank <codes@mail.example.com>"${from === undefined ? '' : ` (got "${from}")`}`,
      );
    }
    const apiUrl = (read('RESEND_API_URL') ?? RESEND_API_URL).replace(/\/$/, '');
    const urlProblem = originProblem('RESEND_API_URL', apiUrl, RESEND_API_URL, nodeEnv);
    if (urlProblem) problems.push(urlProblem);
    if (apiKey !== undefined && from !== undefined && !urlProblem)
      resend = { apiKey, from, apiUrl };
  }

  // The model service's settings are read only for CHAT_REPLIER=llm; the messages never show the key.
  const chatReplier = read('CHAT_REPLIER') ?? 'canned';
  if (!oneOf(chatReplier, CHAT_REPLIERS)) {
    problems.push(`CHAT_REPLIER must be one of ${CHAT_REPLIERS.join(', ')}`);
  }
  let llm: AppConfig['llm'];
  if (chatReplier === 'llm') {
    const apiUrl = read('LLM_API_URL');
    const model = read('LLM_MODEL');
    const apiKey = read('LLM_API_KEY');
    const urlProblem =
      apiUrl === undefined
        ? "LLM_API_URL must be set when CHAT_REPLIER=llm (the model service's address, such as https://api.example.com/v1)"
        : apiUrlProblem('LLM_API_URL', 'https://api.example.com/v1', apiUrl, nodeEnv);
    if (urlProblem) problems.push(urlProblem);
    if (model === undefined) {
      problems.push(
        "LLM_MODEL must be set when CHAT_REPLIER=llm (the model's name at that service)",
      );
    }
    if (apiKey === undefined) {
      problems.push('LLM_API_KEY must be set when CHAT_REPLIER=llm (an API key for that service)');
    }
    if (apiUrl !== undefined && !urlProblem && model !== undefined && apiKey !== undefined) {
      llm = { apiUrl, model, apiKey };
    }
  }

  // The assistant reaches the provider's own API, so it needs no address.
  let assistant: AppConfig['assistant'];
  if (chatReplier === 'assistant') {
    const model = read('LLM_MODEL');
    const apiKey = read('LLM_API_KEY');
    if (model === undefined) {
      problems.push("LLM_MODEL must be set when CHAT_REPLIER=assistant (the model's name)");
    }
    if (apiKey === undefined) {
      problems.push(
        'LLM_API_KEY must be set when CHAT_REPLIER=assistant (an API key for the model)',
      );
    }
    if (model !== undefined && apiKey !== undefined) assistant = { model, apiKey };
  }

  // Only the assistant is traced, so its keys are read only with it. Tracing is on with both
  // keys and off with neither; one alone is a mistake, named at start-up.
  let tracing: AppConfig['tracing'];
  const publicKey = chatReplier === 'assistant' ? read('LANGFUSE_PUBLIC_KEY') : undefined;
  const secretKey = chatReplier === 'assistant' ? read('LANGFUSE_SECRET_KEY') : undefined;
  if ((publicKey === undefined) !== (secretKey === undefined)) {
    problems.push(
      `${publicKey === undefined ? 'LANGFUSE_PUBLIC_KEY' : 'LANGFUSE_SECRET_KEY'} must be set too: tracing needs both Langfuse keys, or neither`,
    );
  }
  if (publicKey !== undefined && secretKey !== undefined) {
    const baseUrl = (read('LANGFUSE_BASE_URL') ?? LANGFUSE_BASE_URL).replace(/\/$/, '');
    // The value isn't shown: an address with credentials in it would print them.
    const urlProblem = originProblem('LANGFUSE_BASE_URL', baseUrl, LANGFUSE_BASE_URL, nodeEnv, {
      showValue: false,
    });
    if (urlProblem) problems.push(urlProblem);
    else tracing = { publicKey, secretKey, baseUrl };
  }

  // The document search (RAG-2) reads its embedding service only when switched on, so no other
  // configuration is affected by these variables; the messages never show the key.
  let documentSearch: AppConfig['documentSearch'];
  const searchSwitch = read('DOCUMENT_SEARCH') ?? 'off';
  if (searchSwitch !== 'on' && searchSwitch !== 'off') {
    problems.push('DOCUMENT_SEARCH must be on or off');
  } else if (searchSwitch === 'on') {
    const apiUrl = (read('EMBEDDING_API_URL') ?? OPENAI_API_URL).replace(/\/$/, '');
    const model = read('EMBEDDING_MODEL');
    const apiKey = read('EMBEDDING_API_KEY');
    const urlProblem = apiUrlProblem('EMBEDDING_API_URL', OPENAI_API_URL, apiUrl, nodeEnv);
    if (urlProblem) problems.push(urlProblem);
    if (model === undefined) {
      problems.push(
        'EMBEDDING_MODEL must be set when DOCUMENT_SEARCH=on (the embedding model the document index was built with, such as text-embedding-3-small)',
      );
    }
    if (apiKey === undefined) {
      problems.push(
        'EMBEDDING_API_KEY must be set when DOCUMENT_SEARCH=on (an API key for the embedding service)',
      );
    }
    if (!urlProblem && model !== undefined && apiKey !== undefined) {
      documentSearch = { apiUrl, model, apiKey };
    }
  }

  // The Telegram bot (RAG-3) answers from the search with the assistant's model, so its values
  // are read only with the search on; both or neither. No message shows either value.
  let telegram: AppConfig['telegram'];
  const botToken = searchSwitch === 'on' ? read('TELEGRAM_BOT_TOKEN') : undefined;
  const webhookSecret = searchSwitch === 'on' ? read('TELEGRAM_WEBHOOK_SECRET') : undefined;
  if ((botToken === undefined) !== (webhookSecret === undefined)) {
    problems.push(
      `${botToken === undefined ? 'TELEGRAM_BOT_TOKEN' : 'TELEGRAM_WEBHOOK_SECRET'} must be set too: the Telegram bot needs its token and its webhook secret, or neither`,
    );
  } else if (botToken !== undefined && webhookSecret !== undefined) {
    let fine = true;
    if (!/^\d+:[\w-]{20,}$/.test(botToken)) {
      problems.push('TELEGRAM_BOT_TOKEN must be the token @BotFather gave, such as 123456:ABC-…');
      fine = false;
    }
    if (!/^[\w-]{32,256}$/.test(webhookSecret)) {
      problems.push(
        `TELEGRAM_WEBHOOK_SECRET must be 32 to 256 letters, digits, "_" or "-"; generate one with: ${GENERATE_WEBHOOK_SECRET}`,
      );
      fine = false;
    }
    if (chatReplier !== 'assistant') {
      problems.push(
        "TELEGRAM_BOT_TOKEN needs CHAT_REPLIER=assistant: the bot answers with the assistant's model (LLM_MODEL, LLM_API_KEY)",
      );
      fine = false;
    }
    if (fine) telegram = { botToken, webhookSecret };
  }

  // Calls to the help desk (VC-1, docs/decisions/0024): all four settings or none. No message
  // shows the key.
  let calls: AppConfig['calls'];
  const appId = read('JAAS_APP_ID');
  const keyId = read('JAAS_KEY_ID');
  const rawKey = read('JAAS_PRIVATE_KEY');
  const helpDeskEmail = read('HELPDESK_EMAIL');
  const callSettings = {
    JAAS_APP_ID: appId,
    JAAS_KEY_ID: keyId,
    JAAS_PRIVATE_KEY: rawKey,
    HELPDESK_EMAIL: helpDeskEmail,
  };
  const unset = Object.keys(callSettings).filter(
    (name) => callSettings[name as keyof typeof callSettings] === undefined,
  );
  if (unset.length > 0 && unset.length < 4) {
    problems.push(
      `${unset.join(', ')} must be set too: calls to the help desk need JAAS_APP_ID, JAAS_KEY_ID, JAAS_PRIVATE_KEY and HELPDESK_EMAIL, or none of them`,
    );
  } else if (
    appId !== undefined &&
    keyId !== undefined &&
    rawKey !== undefined &&
    helpDeskEmail !== undefined
  ) {
    let fine = true;
    if (!JAAS_APP_ID.test(appId)) {
      problems.push(
        `JAAS_APP_ID must be the app id the JaaS console shows, such as vpaas-magic-cookie-1fc542a3e4414a44 (got "${appId}")`,
      );
      fine = false;
    }
    if (!keyId.startsWith(`${appId}/`) || !/^[^\s/]+\/[\w-]+$/.test(keyId)) {
      problems.push(
        `JAAS_KEY_ID must be the key's id as the JaaS console shows it: the app id, a slash and the key, such as ${appId}/4f4910 (got "${keyId}")`,
      );
      fine = false;
    }
    // A host's settings page may keep a PEM on one line, its line breaks written as \n.
    const privateKey = rawKey.replace(/\\n/g, '\n').trim();
    let rsa: boolean;
    try {
      rsa = createPrivateKey(privateKey).asymmetricKeyType === 'rsa';
    } catch {
      rsa = false;
    }
    if (!rsa) {
      problems.push(
        'JAAS_PRIVATE_KEY must be the RSA private key downloaded from the JaaS console, as PEM text (line breaks may be written as \\n)',
      );
      fine = false;
    }
    if (!EMAIL.test(helpDeskEmail)) {
      problems.push(`HELPDESK_EMAIL must be one email address (got "${helpDeskEmail}")`);
      fine = false;
    }
    if (fine) calls = { appId, keyId, privateKey, helpDeskEmail: helpDeskEmail.toLowerCase() };
  }

  const rawTrustProxy = read('TRUST_PROXY');
  let trustProxy = 0;
  if (rawTrustProxy !== undefined) {
    trustProxy = Number(rawTrustProxy);
    if (!/^\d+$/.test(rawTrustProxy) || !Number.isSafeInteger(trustProxy)) {
      problems.push(
        `TRUST_PROXY must be a whole number of proxy hops, 0 or more, such as 1 (got "${rawTrustProxy}")`,
      );
    }
  }

  const jwtSecret = requireSecret('JWT_SECRET');
  const passcodeSecret = requireSecret('PASSCODE_SECRET');
  // Optional; production without it is refused when the server opens its storage
  // (src/storage.ts), after the mailer's own check.
  const mongodbUri = read('MONGODB_URI');

  // A missing secret has always recorded a problem; testing it here narrows its type.
  if (problems.length > 0 || jwtSecret === undefined || passcodeSecret === undefined) {
    throw new ConfigError(problems);
  }
  return {
    port,
    listenHost,
    nodeEnv: nodeEnv as NodeEnv,
    logLevel: logLevel as LogLevel,
    corsOrigin,
    mailer: mailer as MailerKind,
    ...(resend && { resend }),
    chatReplier: chatReplier as ChatReplierKind,
    ...(llm && { llm }),
    ...(assistant && { assistant }),
    ...(tracing && { tracing }),
    ...(documentSearch && { documentSearch }),
    ...(telegram && { telegram }),
    ...(calls && { calls }),
    jwtSecret,
    passcodeSecret,
    trustProxy,
    mongodbUri,
  };
}
