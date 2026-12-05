// Reading the chat's answer (CB-3): server-sent events, one `data: <ChatEvent as JSON>` line and a
// blank line each (the contract's sendChatMessage). Kept free of React so the unit tests load it.
import type { components } from '../../../api/generated/schema';

export type ChatEvent = components['schemas']['ChatEvent'];

/** The event in one block of lines, or null if it holds no event this page knows. */
function eventOf(block: string): ChatEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).replace(/^ /, ''))
    .join('\n');
  if (data === '') return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const event = value as {
    type?: unknown;
    text?: unknown;
    code?: unknown;
    toEmail?: unknown;
    amount?: unknown;
  };
  if (event.type === 'delta' && typeof event.text === 'string') {
    return { type: 'delta', text: event.text };
  }
  if (event.type === 'done') return { type: 'done' };
  if (event.type === 'error') return { type: 'error', code: 'CHAT_UNAVAILABLE' };
  // AI-2: a transfer for the user to review on Send money; nothing was sent.
  if (
    event.type === 'transfer-draft' &&
    typeof event.toEmail === 'string' &&
    Number.isSafeInteger(event.amount) &&
    (event.amount as number) >= 1
  ) {
    return { type: 'transfer-draft', toEmail: event.toEmail, amount: event.amount as number };
  }
  return null;
}

/**
 * Splits text that arrives in pieces into events. A piece can end anywhere, in the middle of an
 * event or of its JSON, so the unfinished rest waits for the next piece.
 */
export function eventSplitter() {
  let pending = '';
  return (piece: string): ChatEvent[] => {
    pending += piece.replace(/\r\n?/g, '\n');
    const blocks = pending.split('\n\n');
    pending = blocks.pop() ?? '';
    return blocks.map(eventOf).filter((event): event is ChatEvent => event !== null);
  };
}

/** The events of a streamed answer, in order, as they arrive. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const split = eventSplitter();
  // With `stream`, the decoder keeps a character whose bytes are split between two pieces until
  // the rest arrives.
  const decoder = new TextDecoder();
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        yield* split(decoder.decode());
        return;
      }
      yield* split(decoder.decode(value, { stream: true }));
    }
  } finally {
    // A reader that stops early (the reply ended, the page went away) lets the connection go.
    await reader.cancel().catch(() => undefined);
  }
}
