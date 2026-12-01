// The chat's answer as server-sent events (CB-1, the contract's sendChatMessage): one `data:` line
// with a ChatEvent as JSON per event, then a blank line (docs/decisions/0019).
import type { Response } from 'express';
import type { components } from '../../../api/generated/schema';

export type ChatEvent = components['schemas']['ChatEvent'];

export const EVENT_STREAM = 'text/event-stream';

/** Starts a 200 event stream: nothing in between may hold it back or keep a copy. */
export function startEventStream(res: Response): void {
  res.status(200);
  res.setHeader('Content-Type', `${EVENT_STREAM}; charset=utf-8`);
  // `no-store` so no cache keeps a reply; `no-transform` and X-Accel-Buffering so a proxy passes
  // each event on as it comes instead of compressing or buffering the whole answer.
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
}

export function writeEvent(res: Response, event: ChatEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}
