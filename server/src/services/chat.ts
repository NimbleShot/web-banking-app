// The help chat's replier (CB-1, docs/decisions/0019): whatever writes the reply sits behind one
// interface, so the route streams a fixed answer and a model's answer the same way.
import type { components } from '../../../api/generated/schema';

/** One message of the conversation: the user's or the chat's, never an instruction. */
export type ChatTurn = components['schemas']['ChatMessage'];

/**
 * A transfer the assistant prepared for the user to review and send on the send-money screen
 * (AI-2, docs/decisions/0020). Nothing was sent and nobody was looked up.
 */
export type TransferDraft = { type: 'transfer-draft'; toEmail: string; amount: number };

/** One piece of a reply: text in order, or a transfer draft. */
export type ReplyPiece = string | TransferDraft;

/** Who asked: always the token's user, never anything from the request's body. */
export type Asker = { userId: string };

export type Replier = {
  /**
   * The reply to the conversation's last message, in pieces, in order. `signal` aborts when the
   * client has gone, so a replier stops work nobody will read. The fixed answers and the model
   * service ignore `asker`; the assistant reads that user's account and nobody else's.
   */
  reply(
    conversation: readonly ChatTurn[],
    signal: AbortSignal,
    asker?: Asker,
  ): AsyncIterable<ReplyPiece>;
  /**
   * The stored conversation of `asker`, oldest first (AI-3). Only the assistant keeps one; the
   * others have none to give.
   */
  conversation?(asker: Asker): Promise<ChatTurn[]>;
  /** Forgets the stored conversation of `asker`, so the next message starts a new one. */
  forget?(asker: Asker): Promise<void>;
};

/**
 * Thrown by a replier whose service failed (it answered an error, timed out or couldn't be
 * reached). Before any text the route answers 503 CHAT_UNAVAILABLE; after some, an error event.
 */
export class ReplyUnavailableError extends Error {
  constructor() {
    super('The reply could not be written');
    this.name = 'ReplyUnavailableError';
  }
}

type Topic = { keywords: RegExp; answer: string };

/**
 * Tried in order; the first whose keywords appear in the question answers it. The passcode comes
 * before the password, so "I forgot my passcode" gets the passcode's answer.
 */
export const CANNED_TOPICS: readonly Topic[] = [
  {
    keywords: /\b(passcode|code|otp|verify|verification|email didn'?t)\b/,
    answer:
      "After you sign up we email you a 6-digit passcode. It works for 10 minutes and for 5 tries. If it didn't arrive, check your spam folder, then ask for a new one: you can after a minute, up to 5 times an hour.",
  },
  {
    keywords: /\b(password|forgot|forgotten|reset)\b/,
    answer:
      'On the sign-in screen, choose "Forgot password?" and enter your email. If it has an account, we email you a 6-digit code: enter it with your new password, then sign in.',
  },
  {
    keywords: /\b(balance|transactions?|history|statement|how much)\b/,
    answer:
      "I can't see your account. Your balance and your latest transactions, newest first, are on your dashboard.",
  },
  {
    keywords: /\b(send|sending|transfer|transfers|pay|payment)\b/,
    answer:
      'Open "Send money" from the dashboard, type the recipient\'s email and the amount, and press Send. The money moves at once when your balance covers it; the recipient needs a verified account.',
  },
  {
    keywords: /\b(bell|notifications?|arrived|received)\b/,
    answer:
      'The bell at the top counts the money that arrived while your page was open. Press it to see who sent what; the list empties when you reload or sign out.',
  },
  {
    keywords: /\b(sign ?up|register|open an account|new account)\b/,
    answer:
      'Choose "Sign up", enter your email, phone number and a password, then type the 6-digit passcode we email you. Your account opens with a starting balance.',
  },
  {
    keywords: /\b(sign ?out|log ?out|logout)\b/,
    answer:
      'Press "Sign out" at the top of the dashboard or the send-money screen. This device forgets your session at once.',
  },
  {
    keywords: /\b(safe|safety|secure|security|scam|fraud|phishing)\b/,
    answer:
      "We never ask for your password or passcode, in a chat or by email. Don't share them, sign out on shared computers, and check the recipient's email before you send money.",
  },
];

/** The answer to anything the table doesn't cover. */
export const CANNED_FALLBACK =
  'I can help with sending money, your balance, the emailed passcode, a forgotten password, signing up, the bell, signing out and keeping your account safe. What would you like to know?';

/** The fixed answer to a question: the first matching topic's, or the fallback. */
export function cannedAnswer(question: string): string {
  const text = question.toLowerCase();
  return CANNED_TOPICS.find((topic) => topic.keywords.test(text))?.answer ?? CANNED_FALLBACK;
}

/**
 * Answers the last message from the table, a word at a time (each word keeps its trailing
 * space), so the page reads it as it reads a model's reply. Earlier messages are ignored.
 */
export const cannedReplier: Replier = {
  async *reply(conversation, signal) {
    const question = conversation.at(-1)?.content ?? '';
    for (const word of cannedAnswer(question).split(/(?<= )/)) {
      if (signal.aborted) return;
      yield word;
    }
  },
};
