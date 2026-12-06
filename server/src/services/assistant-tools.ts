// The assistant's tools (AI-1, AI-2, docs/decisions/0020). Each is built for one request and bound
// to the token's user: no tool takes a user, so nothing the model writes can point it at another
// account. Arguments come from the model, so every one is checked here before it is used.
import { tool } from '@langchain/core/tools';
import type { TransactionRepository } from '../repositories/transactions';
import type { UserRepository } from '../repositories/users';
import type { TransferDraft } from './chat';

/** The most a transfer may carry, as the contract's TransferRequest allows: ₪1,000,000.00. */
export const MAX_TRANSFER_AGOROT = 100_000_000;

/** `₪5,234.00` from agorot: the model gets shekels as people write them, never agorot. */
export function shekels(agorot: number): string {
  const sign = agorot < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(agorot) / 100).toLocaleString('en-US');
  const cents = String(Math.abs(agorot) % 100).padStart(2, '0');
  return `${sign}₪${whole}.${cents}`;
}

/**
 * Agorot from an amount the model wrote: digits with at most two decimals, an optional ₪ and
 * commas between thousands only. A comma anywhere else ("12,50", a decimal comma) is refused,
 * not read as a thousands separator, which would draft a sum 100 times too large. Undefined
 * unless it is a positive amount a transfer may carry.
 */
export function parseShekels(text: string): number | undefined {
  const plain = text.replace(/[₪\s]/g, '');
  const match = /^(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.(\d{1,2}))?$/.exec(plain);
  if (!match) return undefined;
  const shekels = Number(match[1]!.replace(/,/g, ''));
  const agorot = shekels * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return agorot >= 1 && agorot <= MAX_TRANSFER_AGOROT ? agorot : undefined;
}

/** A loose but sufficient email check: the send-money form checks it again before anything moves. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A refusal meant for the model, such as a bad amount; its message is safe to show it. */
export class ToolRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolRefusal';
  }
}

/** Runs a tool's body; any failure but a refusal reaches the model as one plain sentence. */
async function guarded(body: () => Promise<string> | string): Promise<string> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof ToolRefusal) throw error;
    throw new ToolRefusal('The account could not be read just now.');
  }
}

export type ToolDeps = {
  users: Pick<UserRepository, 'findById'>;
  transactions: Pick<TransactionRepository, 'listFor'>;
};

/** The tools for one request of `userId`; `onDraft` receives each transfer draft. */
export function accountTools(
  deps: ToolDeps,
  userId: string,
  onDraft: (draft: TransferDraft) => void,
) {
  const getBalance = tool(
    () =>
      guarded(async () => {
        const user = await deps.users.findById(userId);
        if (!user) throw new ToolRefusal('The account was not found.');
        return JSON.stringify({ balance: shekels(user.balance) });
      }),
    {
      name: 'get_balance',
      description: "Returns the signed-in customer's current balance in shekels.",
      schema: { type: 'object', properties: {} },
    },
  );

  const listTransactions = tool(
    (input: Record<string, unknown>) =>
      guarded(async () => {
        const asked = Number(input.limit);
        const limit = Number.isInteger(asked) && asked >= 1 && asked <= 20 ? asked : 10;
        const records = await deps.transactions.listFor(userId, limit);
        if (!records) throw new ToolRefusal('The account was not found.');
        return JSON.stringify(
          records.map((record) => {
            const sent = record.fromUserId === userId;
            return {
              date: record.createdAt.toISOString().slice(0, 10),
              direction: sent ? 'sent' : 'received',
              otherParty: sent ? record.toEmail : record.fromEmail,
              amount: shekels(record.amount),
            };
          }),
        );
      }),
    {
      name: 'list_transactions',
      description:
        "Returns the signed-in customer's most recent transfers, newest first: date, whether it was sent or received, the other party's email and the amount in shekels.",
      schema: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'How many, default 10.' },
        },
      },
    },
  );

  const draftTransfer = tool(
    (input: Record<string, unknown>) => {
      const toEmail = typeof input.toEmail === 'string' ? input.toEmail.trim() : '';
      if (!EMAIL.test(toEmail) || toEmail.length > 254) {
        throw new ToolRefusal('The recipient must be an email address, as the user gave it.');
      }
      const amount =
        typeof input.amount === 'string' || typeof input.amount === 'number'
          ? parseShekels(String(input.amount))
          : undefined;
      if (amount === undefined) {
        throw new ToolRefusal(
          'The amount must be a positive sum in shekels with at most two decimals, up to ₪1,000,000.00.',
        );
      }
      onDraft({ type: 'transfer-draft', toEmail, amount });
      return 'The draft is on the screen. Nothing was sent: the customer reviews it on Send money and presses Send to transfer.';
    },
    {
      name: 'draft_transfer',
      description:
        "Prepares a transfer for the customer to review and send themselves on the Send money screen. It sends nothing and checks no recipient. Use it when the customer asks to send money and has given the recipient's email and the amount.",
      schema: {
        type: 'object',
        properties: {
          toEmail: { type: 'string', description: "The recipient's email address." },
          amount: {
            type: 'string',
            description: 'The amount in shekels, such as "250" or "99.90".',
          },
        },
        required: ['toEmail', 'amount'],
      },
    },
  );

  return [getBalance, listTransactions, draftTransfer];
}
