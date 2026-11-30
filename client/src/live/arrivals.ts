// The money received during this visit (RT-4). It lives in memory only: a reload or sign-out
// empties it. An announcement can come twice for one transfer (docs/decisions/0018), so the id
// decides what is new.
import type { components } from '../../../api/generated/schema';

type Transaction = components['schemas']['Transaction'];

export type Arrivals = {
  /** Newest first, one per transfer id. */
  items: Transaction[];
  /** How many arrived since the list was last opened. */
  unseen: number;
};

export const NO_ARRIVALS: Arrivals = { items: [], unseen: 0 };

/** Adds a received transfer. One already here (a repeated announcement) returns `arrivals` itself. */
export function arrive(arrivals: Arrivals, transaction: Transaction): Arrivals {
  if (arrivals.items.some(({ id }) => id === transaction.id)) return arrivals;
  return { items: [transaction, ...arrivals.items], unseen: arrivals.unseen + 1 };
}

/** The list was opened: everything in it has been seen. */
export function lookAt(arrivals: Arrivals): Arrivals {
  return arrivals.unseen === 0 ? arrivals : { ...arrivals, unseen: 0 };
}
