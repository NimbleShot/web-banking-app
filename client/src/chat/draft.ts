// AI-2: the transfer the chat's assistant prepared, carried to Send money in the navigation's
// state (docs/decisions/0020). Kept free of React for the unit tests.
import { formAmount } from '../format';
import type { TransferDraft } from './conversation';

/** The navigation state that opens Send money with a draft. */
export const draftState = (draft: TransferDraft) => ({ draft });

/**
 * The form's starting fields from a navigation's state. Only the two fields are taken, and only
 * with the right shape; nothing is sent until the user presses Send.
 */
export function draftFrom(state: unknown): { toEmail: string; amount: string } | undefined {
  const draft = (state as { draft?: { toEmail?: unknown; amount?: unknown } } | null)?.draft;
  if (typeof draft?.toEmail !== 'string' || !Number.isSafeInteger(draft.amount)) return undefined;
  const agorot = draft.amount as number;
  return agorot >= 1 ? { toEmail: draft.toEmail, amount: formAmount(agorot) } : undefined;
}
