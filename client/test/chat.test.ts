import { describe, expect, it } from '@jest/globals';
import {
  CHAT_UNAVAILABLE_MESSAGE,
  type ChatEntry,
  chatFailureMessage,
  historyFor,
} from '../src/chat/conversation';
import { type ChatEvent, eventSplitter, readEvents } from '../src/chat/stream';

/** A body that arrives in exactly these byte pieces. */
const bodyOf = (pieces: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(piece);
      controller.close();
    },
  });

async function eventsOf(body: ReadableStream<Uint8Array>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of readEvents(body)) events.push(event);
  return events;
}

describe('the help chat on the page (CB-3)', () => {
  it('[CB-3] reads the events of a reply however its bytes are split, a character across two pieces included', async () => {
    const text =
      'data: {"type":"delta","text":"שלום "}\n\ndata: {"type":"delta","text":"there"}\n\ndata: {"type":"done"}\n\n';
    const encoder = new TextEncoder();
    const bytes = encoder.encode(text);
    const byteAt = (part: string) => encoder.encode(text.slice(0, text.indexOf(part))).length;
    // Cut inside the first Hebrew letter (two bytes), inside a JSON value and between the blank lines.
    const cuts = [0, byteAt('ש') + 1, byteAt('there') + 2, bytes.length - 1, bytes.length];
    const pieces = cuts.slice(1).map((end, i) => bytes.slice(cuts[i], end));

    const expected = [
      { type: 'delta', text: 'שלום ' },
      { type: 'delta', text: 'there' },
      { type: 'done' },
    ];
    expect(await eventsOf(bodyOf(pieces))).toEqual(expected);
    expect(await eventsOf(bodyOf([bytes]))).toEqual(expected);
    // Text that is no event this page knows is skipped.
    expect(eventSplitter()('data: {"type":"other"}\n\n: a comment\n\ndata: not json\n\n')).toEqual(
      [],
    );
  });

  it('[CB-3] sends back the newest 20 finished messages, each cut to 2,000 characters', () => {
    const entries: ChatEntry[] = Array.from({ length: 24 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `message ${i}`,
      state: 'done',
    }));
    entries[22] = { role: 'user', content: 'x'.repeat(2500), state: 'done' };
    entries[23] = { role: 'assistant', content: 'half a rep', state: 'cut' };
    const withEmpty: ChatEntry[] = [
      ...entries,
      { role: 'user', content: 'Is my money safe?', state: 'done' },
      { role: 'assistant', content: '', state: 'cut' },
    ];
    const asking: ChatEntry[] = [
      ...entries,
      { role: 'assistant', content: 'Op', state: 'streaming' },
    ];

    const history = historyFor(withEmpty);

    expect(history).toHaveLength(20);
    expect(history[0]).toEqual({ role: 'assistant', content: 'message 5' });
    expect(history.at(-3)).toEqual({ role: 'user', content: 'x'.repeat(2000) });
    expect(history.at(-2)).toEqual({ role: 'assistant', content: 'half a rep' });
    expect(history.at(-1)).toEqual({ role: 'user', content: 'Is my money safe?' });
    expect(historyFor(asking).at(-1)).toEqual({ role: 'assistant', content: 'half a rep' });
  });

  it('[CB-3] tells the limit, an unavailable chat and a lost connection apart', () => {
    expect(
      chatFailureMessage({
        kind: 'problem',
        status: 429,
        code: 'RATE_LIMITED',
        fields: {},
        retryAfter: 1500,
      }),
    ).toBe("You've sent a lot of messages. Try again in 25 minutes.");
    expect(
      chatFailureMessage({
        kind: 'problem',
        status: 503,
        code: 'CHAT_UNAVAILABLE',
        fields: {},
        retryAfter: null,
      }),
    ).toBe(CHAT_UNAVAILABLE_MESSAGE);
    expect(chatFailureMessage({ kind: 'network' })).toBe(
      "We couldn't reach the bank. Check your connection and try again.",
    );
  });
});
