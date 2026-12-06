// AI-2: the assistant's transfer drafts on the page. The stream carries a draft, and Send money starts
// from it with both fields filled, as the form reads them. Nothing here sends money.
import { describe, expect, it } from '@jest/globals';
import { entriesFrom } from '../src/chat/conversation';
import { draftFrom, draftState } from '../src/chat/draft';
import { eventSplitter } from '../src/chat/stream';
import { checkAmount } from '../src/forms/amount';

const DANA = 'dana@example.com';
const block = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;

describe('[AI-2] transfer drafts on the page', () => {
  it('[AI-2] the stream reads a transfer-draft event and drops one with a malformed amount or recipient', () => {
    const split = eventSplitter();

    const events = split(
      block({ type: 'transfer-draft', toEmail: DANA, amount: 125_050 }) +
        block({ type: 'transfer-draft', toEmail: DANA, amount: 0 }) +
        block({ type: 'transfer-draft', toEmail: DANA, amount: 12.5 }) +
        block({ type: 'transfer-draft', toEmail: DANA, amount: '125050' }) +
        block({ type: 'transfer-draft', amount: 125_050 }) +
        block({ type: 'done' }),
    );

    expect(events).toEqual([
      { type: 'transfer-draft', toEmail: DANA, amount: 125_050 },
      { type: 'done' },
    ]);
  });

  it("[AI-2] a draft fills Send money's fields as the form reads them, and anything else fills nothing", () => {
    for (const [agorot, text] of [
      [125_050, '1250.50'],
      [5, '0.05'],
      [100_000_000, '1000000.00'],
    ] as const) {
      const fields = draftFrom(draftState({ toEmail: DANA, amount: agorot }));
      expect(fields).toEqual({ toEmail: DANA, amount: text });
      expect(checkAmount(fields!.amount)).toEqual({ ok: true, agorot });
    }
    for (const state of [
      null,
      undefined,
      {},
      { draft: { toEmail: DANA, amount: 0 } },
      { draft: { toEmail: DANA, amount: 1.5 } },
      { draft: { toEmail: DANA, amount: '100' } },
      { draft: { amount: 100 } },
    ]) {
      expect(draftFrom(state)).toBeUndefined();
    }
  });
});

describe('[AI-3] the stored conversation on the page', () => {
  it('[AI-3] the stored messages become finished entries, in order', () => {
    expect(
      entriesFrom([
        { role: 'user', content: 'What is my balance?' },
        { role: 'assistant', content: 'It is ₪1,234.56.' },
      ]),
    ).toEqual([
      { role: 'user', content: 'What is my balance?', state: 'done' },
      { role: 'assistant', content: 'It is ₪1,234.56.', state: 'done' },
    ]);
    expect(entriesFrom([])).toEqual([]);
  });
});
