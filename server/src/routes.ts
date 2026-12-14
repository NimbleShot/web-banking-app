import { type RequestHandler, Router } from 'express';
import type { AppDeps } from './app';
import type { components } from '../../api/generated/schema';
import { authenticatedUserId } from './http/auth';
import { finiteQueryNumbers } from './http/contract';
import { unauthorizedProblem } from './http/errors';
import { type Problem, problem, sendProblem } from './http/problem';
import { clientKey, createRateLimiters } from './http/rate-limits';
import { createAccountService } from './services/accounts';
import { createCallService } from './services/help-desk-calls';
import { createLoginService } from './services/login';
import { createPasscodeService } from './services/passcodes';
import { createPasswordResetService } from './services/password-resets';
import { argon2PasswordHasher } from './services/passwords';
import { ACCESS_TOKEN_TTL_SECONDS, type TokenService } from './services/tokens';
import { sendAfterAnswer } from './mail/after-answer';
import { MailerError } from './mail/resend';
import { createSignUpService } from './services/sign-up';
import { type SendOutcome, type Transaction, createTransferService } from './services/transfers';
import type { Notifier } from './live';
import { startEventStream, writeEvent } from './http/event-stream';
import {
  type ChatTurn,
  type Replier,
  type ReplyPiece,
  ReplyUnavailableError,
} from './services/chat';

type Schemas = components['schemas'];

/** createTransfer's refusals: the contract's 422 examples, and a 401 if the sender is gone. */
function refusal(result: Exclude<SendOutcome['result'], 'sent'>): Problem {
  switch (result) {
    case 'unknown-sender':
      // The token's user was there at the token check and is gone now: the same 401.
      return unauthorizedProblem();
    case 'key-reused':
      return problem(422, 'IDEMPOTENCY_KEY_REUSED', 'This key belongs to another transfer');
    case 'self-transfer':
      return problem(422, 'SELF_TRANSFER', "You can't send money to yourself");
    case 'recipient-not-found':
      return problem(422, 'RECIPIENT_NOT_FOUND', 'No user with that email');
    case 'insufficient-funds':
      return problem(422, 'INSUFFICIENT_FUNDS', 'Insufficient funds');
  }
}

const transactionBody = (transaction: Transaction): Schemas['Transaction'] => ({
  ...transaction,
  createdAt: transaction.createdAt.toISOString(),
});

export type RouteDeps = Pick<AppDeps, 'config' | 'clock' | 'logger' | 'mailer' | 'repositories'> & {
  /** The app's one token service, shared with the token check. */
  tokens: TokenService;
  notifier: Notifier;
  /** Writes the help chat's replies (docs/decisions/0019). */
  replier: Replier;
} & Pick<AppDeps, 'documents'>;

/**
 * The contract's operations. The contract chain has validated every request body before a
 * handler runs, so handlers read `req.body` as the contract's request type.
 */
export function createRoutes(deps: RouteDeps): Router {
  const passcodes = createPasscodeService({ secret: deps.config.passcodeSecret });
  // Passcode emails go out after the answer (DP-2).
  const mailer = sendAfterAnswer(deps.mailer, deps.logger);
  const signUps = createSignUpService({
    ...deps.repositories,
    mailer,
    clock: deps.clock,
    passcodes,
    passwords: argon2PasswordHasher,
  });
  const passwordResets = createPasswordResetService({
    users: deps.repositories.users,
    passwordResets: deps.repositories.passwordResets,
    mailer,
    clock: deps.clock,
    passcodes,
    passwords: argon2PasswordHasher,
  });
  const { tokens } = deps;
  const accounts = createAccountService({ users: deps.repositories.users });
  const logins = createLoginService({
    users: deps.repositories.users,
    passwords: argon2PasswordHasher,
  });
  const accessToken = async (userId: string): Promise<Schemas['AccessToken']> => ({
    accessToken: await tokens.sign(userId),
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
  const transfers = createTransferService({
    transactions: deps.repositories.transactions,
    clock: deps.clock,
  });
  const limits = createRateLimiters({ clock: deps.clock, logger: deps.logger });
  // Calls to the help desk (docs/decisions/0024): none unless configured.
  const calls =
    deps.config.calls && createCallService({ settings: deps.config.calls, clock: deps.clock });
  const router = Router();

  // SU-1, SU-2, SU-3, OTP-1
  router.post('/api/v1/auth/signup', limits.email, async (req, res) => {
    const { email } = req.body as Schemas['SignUpRequest'];
    const outcome = await signUps.signUp(email);
    if (outcome.result === 'taken') {
      sendProblem(res, problem(409, 'EMAIL_TAKEN', 'Email already registered'));
      return;
    }
    const body: Schemas['PendingSignUp'] = { email: outcome.email, status: 'pending' };
    res.status(202).json(body);
  });

  // OTP-1, SEC-4: the same bodiless 202 whether or not anything was sent (the contract declares
  // no content for it).
  router.post('/api/v1/auth/otp/resend', limits.email, async (req, res) => {
    const { email } = req.body as Schemas['ResendOtpRequest'];
    await signUps.resend(email);
    res.status(202).end();
  });

  // OTP-2, OTP-3, SU-2, DB-2, SEC-1: every failure is the same 401, so the answer never tells a
  // wrong passcode from an unknown, expired or already verified email.
  router.post('/api/v1/auth/otp/verify', limits.credentials, async (req, res) => {
    const outcome = await signUps.verify(req.body as Schemas['VerifyOtpRequest']);
    if (outcome.result === 'invalid') {
      sendProblem(res, problem(401, 'PASSCODE_INVALID', 'Wrong or expired passcode'));
      return;
    }
    res.json(await accessToken(outcome.user.id));
  });

  // LG-1, LG-2, SEC-4: a wrong password, an unknown email and a pending sign-up get one answer.
  router.post('/api/v1/auth/login', limits.credentials, async (req, res) => {
    const { email, password } = req.body as Schemas['LoginRequest'];
    const outcome = await logins.login(email, password);
    if (outcome.result === 'invalid') {
      sendProblem(res, problem(401, 'INVALID_CREDENTIALS', 'Wrong email or password'));
      return;
    }
    res.json(await accessToken(outcome.user.id));
  });

  // PW-1, SEC-4: the same bodiless 202 whether or not anything was sent.
  router.post('/api/v1/auth/password/forgot', limits.email, async (req, res) => {
    const { email } = req.body as Schemas['PasswordResetRequest'];
    await passwordResets.request(email);
    res.status(202).end();
  });

  // PW-1, SEC-4, SU-3: the contract has checked the password rules before this runs, so a bad
  // password never uses up the passcode. Every failure is the same 401 as verifyOtp's.
  router.post('/api/v1/auth/password/reset', limits.credentials, async (req, res) => {
    const outcome = await passwordResets.reset(req.body as Schemas['ResetPasswordRequest']);
    if (outcome.result === 'invalid') {
      sendProblem(res, problem(401, 'PASSCODE_INVALID', 'Wrong or expired passcode'));
      return;
    }
    res.status(204).end();
  });

  // DB-1, DB-3: the token check has already run; the account is the token's user, nobody else's.
  router.get('/api/v1/me', async (_req, res) => {
    const user = await accounts.getAccount(authenticatedUserId(res));
    if (!user) {
      // The token's user was there at the token check and is gone now: the same 401.
      sendProblem(res, unauthorizedProblem());
      return;
    }
    const body: Schemas['Account'] = {
      id: user.id,
      email: user.email,
      phone: user.phone,
      balance: user.balance,
      createdAt: user.createdAt.toISOString(),
    };
    res.json(body);
  });

  // DB-3, TX-4, TX-5, DB-1: the token user's transfers, sent and received, newest first, each
  // amount signed from their side. Not rate-limited (docs/decisions/0011).
  router.get('/api/v1/transactions', finiteQueryNumbers, async (req, res) => {
    // The contract has checked 1 to 50, finiteQueryNumbers that it is finite, and the default 20
    // is filled in.
    const { limit } = req.query as { limit?: unknown };
    if (typeof limit !== 'number') throw new Error('The contract did not fill in limit');
    const items = await transfers.list(authenticatedUserId(res), limit);
    if (!items) {
      // The token's user was there at the token check and is gone now: the same 401.
      sendProblem(res, unauthorizedProblem());
      return;
    }
    const body: Schemas['TransactionList'] = { items: items.map(transactionBody) };
    res.json(body);
  });

  // TX-1..TX-9, DB-1: the sender is the token's user; the body names only the recipient and the
  // amount (the contract refuses any other field), and the contract requires the one-time key.
  // The store's one step checks the key, self, recipient and funds in that order and moves the
  // money. Not rate-limited (docs/decisions/0011).
  router.post('/api/v1/transfers', async (req, res) => {
    const { toEmail, amount } = req.body as Schemas['CreateTransferRequest'];
    // The contract's validator has already refused a missing or malformed key. It accepts a UUID
    // in any letter case and with a `urn:uuid:` prefix; the stores compare keys exactly, so every
    // spelling of one UUID becomes the same key.
    const idempotencyKey = (req.get('Idempotency-Key') as string)
      .toLowerCase()
      .replace(/^urn:uuid:/, '');
    const outcome = await transfers.send(authenticatedUserId(res), toEmail, amount, idempotencyKey);
    if (outcome.result !== 'sent') {
      sendProblem(res, refusal(outcome.result));
      return;
    }
    const body: Schemas['TransferResult'] = {
      transaction: transactionBody(outcome.transaction),
      balance: outcome.balance,
    };
    res.status(201).json(body);
    // RT-2: the recipient's open pages hear about it once the answer is out, so announcing can
    // never change the answer. A repeated request announces the same id again; the page ignores
    // an id it has shown (docs/decisions/0018).
    try {
      deps.notifier.transferReceived(
        outcome.recipient.userId,
        transactionBody(outcome.recipient.transaction),
      );
    } catch (error) {
      req.log.error({ err: error }, 'live announcement failed');
    }
  });

  // CB-1, CB-2, AI-1, AI-2: the signed-in user's question and the visit's earlier messages (the contract has
  // checked the roles and lengths), answered as a stream of events. Limited per account
  // (docs/decisions/0019); neither the question nor the reply is logged. The answer waits for the
  // reply's first piece: a replier that fails before it, or writes nothing, answers 503; one that
  // fails after it ends the stream with an error event. A client that hangs up stops the replier
  // and gets nothing more.
  router.post('/api/v1/chat', limits.chat, async (req, res) => {
    const { message, history } = req.body as Schemas['ChatRequest'];
    const conversation: ChatTurn[] = [...history, { role: 'user', content: message }];
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    // The asker is the token's user only (docs/decisions/0020): the assistant reads that account.
    const asker = { userId: authenticatedUserId(res) };
    const pieces = deps.replier.reply(conversation, gone.signal, asker)[Symbol.asyncIterator]();
    const unavailable = () => problem(503, 'CHAT_UNAVAILABLE', 'The chat is unavailable');

    let piece: IteratorResult<ReplyPiece>;
    try {
      piece = await pieces.next();
    } catch (error) {
      if (gone.signal.aborted) return;
      if (error instanceof ReplyUnavailableError) {
        sendProblem(res, unavailable());
        return;
      }
      throw error;
    }
    if (gone.signal.aborted) return;
    if (piece.done) {
      sendProblem(res, unavailable());
      return;
    }

    startEventStream(res);
    try {
      while (!piece.done) {
        writeEvent(
          res,
          typeof piece.value === 'string' ? { type: 'delta', text: piece.value } : piece.value,
        );
        piece = await pieces.next();
        if (gone.signal.aborted) return;
      }
    } catch (error) {
      if (gone.signal.aborted) return;
      // The answer has started, so the error handler can't answer it: say so in the stream.
      if (!(error instanceof ReplyUnavailableError))
        req.log.error({ err: error }, 'chat reply failed');
      writeEvent(res, { type: 'error', code: 'CHAT_UNAVAILABLE' });
      res.end();
      return;
    }
    writeEvent(res, { type: 'done' });
    res.end();
  });

  // AI-3: the stored conversation, for the token's user only (docs/decisions/0020). Repliers that
  // keep none answer an empty list, and forgetting changes nothing.
  router.get('/api/v1/chat', async (_req, res) => {
    const asker = { userId: authenticatedUserId(res) };
    const messages = (await deps.replier.conversation?.(asker)) ?? [];
    res.json({ messages } satisfies Schemas['ChatConversation']);
  });

  router.delete('/api/v1/chat', async (_req, res) => {
    await deps.replier.forget?.({ userId: authenticatedUserId(res) });
    res.status(204).end();
  });

  // VC-1, VC-2: a call to the help desk (docs/decisions/0024). The caller is the token's user
  // only; the help desk is emailed before the answer, so a 201 means it has been told. Neither
  // meeting token is logged; a failed email is logged by its status only.
  // Calls off answer 503 ahead of the limiter, so they never count against it.
  const callsUnavailable = () =>
    problem(503, 'CALLS_UNAVAILABLE', "The help desk can't take calls right now");
  const callsConfigured: RequestHandler = (_req, res, next) => {
    if (calls) next();
    else sendProblem(res, callsUnavailable());
  };
  router.post('/api/v1/calls', callsConfigured, limits.calls, async (req, res) => {
    if (!calls || !deps.config.calls) throw new Error('calls are not configured');
    const user = await accounts.getAccount(authenticatedUserId(res));
    if (!user) {
      // The token's user was there at the token check and is gone now: the same 401.
      sendProblem(res, unauthorizedProblem());
      return;
    }
    const call = await calls.start({ userId: user.id, email: user.email });
    try {
      await deps.mailer.sendHelpDeskCall({
        to: deps.config.calls.helpDeskEmail,
        callerEmail: user.email,
        joinUrl: call.helpDeskUrl,
      });
    } catch (error) {
      // A MailerError holds only the status or the kind of failure; any other error's message
      // might hold the link, so only its type is logged.
      const err =
        error instanceof MailerError
          ? error
          : { type: error instanceof Error ? error.name : typeof error };
      req.log.error({ err }, 'help desk call email not sent');
      sendProblem(res, callsUnavailable());
      return;
    }
    const body: Schemas['HelpDeskCall'] = {
      domain: call.domain,
      appId: call.appId,
      room: call.room,
      token: call.token,
    };
    res.status(201).json(body);
  });

  // RAG-7: a visitor's question to the public documents (docs/decisions/0023). No token is read:
  // the contract leaves it open, and the answerer sees no account. Limited per client address;
  // the answerer counts the day's answers with the Telegram bot's. The address reaches the
  // answerer only to be hashed, and neither the question nor the answer is logged.
  router.post('/api/v1/documents/questions', limits.documents, async (req, res) => {
    if (!deps.documents) {
      sendProblem(res, problem(503, 'CHAT_UNAVAILABLE', 'The chat is unavailable'));
      return;
    }
    const { question } = req.body as Schemas['DocumentQuestion'];
    const { text, outcome } = await deps.documents.answer(question, clientKey(req), 'web');
    if (outcome === 'failed') {
      sendProblem(res, problem(503, 'CHAT_UNAVAILABLE', 'The chat is unavailable'));
      return;
    }
    if (outcome === 'chat-limit') {
      res.setHeader('Retry-After', '3600');
      sendProblem(res, problem(429, 'RATE_LIMITED', 'Too many requests'));
      return;
    }
    res.json({ answer: text } satisfies Schemas['DocumentAnswer']);
  });

  return router;
}
