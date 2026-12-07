// RAG-6: the documents are read as data and shown without HTML from their text.
import { describe, expect, it } from '@jest/globals';
import {
  documentLinks,
  parseBlocks,
  parseDocument,
  parseInline,
  sectionAnchor,
} from '../src/documents/markdown';

const SOURCE = `---
title: Fee Schedule
slug: fee-schedule
updated: 2026-12-06
---

# Fee Schedule

> Parsec Bank is a fictional bank.
> No real money is involved.

## 2. Services and their fees

Every service is **free**, as the
*Terms* say: write to \`support@parsec-bank.example\`.

- Sending money
  at any amount
- Receiving money

1. Sign in.
2. Open Send money.

### What about <script>alert(1)</script>?
`;

describe('[RAG-6] the documents as the page shows them', () => {
  it('[RAG-6] front matter, headings with anchors, paragraphs, lists and quotes are read as blocks', () => {
    const doc = parseDocument(SOURCE);

    expect(doc).toEqual(
      expect.objectContaining({
        slug: 'fee-schedule',
        title: 'Fee Schedule',
        updated: '2026-12-06',
      }),
    );
    expect(doc.blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Fee Schedule', id: 'fee-schedule' },
      { kind: 'quote', text: 'Parsec Bank is a fictional bank. No real money is involved.' },
      {
        kind: 'heading',
        level: 2,
        text: '2. Services and their fees',
        id: '2-services-and-their-fees',
      },
      {
        kind: 'paragraph',
        text: 'Every service is **free**, as the *Terms* say: write to `support@parsec-bank.example`.',
      },
      { kind: 'list', ordered: false, items: ['Sending money at any amount', 'Receiving money'] },
      { kind: 'list', ordered: true, items: ['Sign in.', 'Open Send money.'] },
      {
        kind: 'heading',
        level: 3,
        text: 'What about <script>alert(1)</script>?',
        id: 'what-about-scriptalert1script',
      },
    ]);
  });

  it('[RAG-6] bold, italic and code are split out; anything else, tags included, stays plain words', () => {
    expect(parseInline('Every service is **free**, as the *Terms* say: `a@b.example`.')).toEqual([
      { kind: 'text', text: 'Every service is ' },
      { kind: 'bold', text: 'free' },
      { kind: 'text', text: ', as the ' },
      { kind: 'italic', text: 'Terms' },
      { kind: 'text', text: ' say: ' },
      { kind: 'code', text: 'a@b.example' },
      { kind: 'text', text: '.' },
    ]);
    expect(parseInline('<img src=x onerror=alert(1)> 2 * 3 = 6')).toEqual([
      { kind: 'text', text: '<img src=x onerror=alert(1)> 2 * 3 = 6' },
    ]);
  });

  it("[RAG-6] anchors follow the server's rule: lower case, punctuation dropped, spaces to hyphens", () => {
    expect(sectionAnchor('4. Sending money: limits & checks')).toBe(
      '4-sending-money-limits--checks',
    );
    expect(sectionAnchor('Fees')).toBe('fees');
  });

  it("[RAG-6] a reply's document paths become links, ending before the punctuation after them", () => {
    expect(
      documentLinks(
        'Sending money is free (Fee Schedule, /documents/fee-schedule#2-services-and-their-fees). See /documents/faq.',
      ),
    ).toEqual([
      { kind: 'text', text: 'Sending money is free (Fee Schedule, ' },
      {
        kind: 'link',
        path: '/documents/fee-schedule#2-services-and-their-fees',
        text: '/documents/fee-schedule#2-services-and-their-fees',
      },
      { kind: 'text', text: '). See ' },
      { kind: 'link', path: '/documents/faq', text: '/documents/faq' },
      { kind: 'text', text: '.' },
    ]);
    expect(documentLinks('No link here.')).toEqual([{ kind: 'text', text: 'No link here.' }]);
    // A full address is one link, to the page inside the app.
    expect(
      documentLinks('See https://parsec-bank.nimni.uk/documents/faq#4-sending-money.'),
    ).toEqual([
      { kind: 'text', text: 'See ' },
      {
        kind: 'link',
        path: '/documents/faq#4-sending-money',
        text: 'https://parsec-bank.nimni.uk/documents/faq#4-sending-money',
      },
      { kind: 'text', text: '.' },
    ]);
    expect(parseBlocks('')).toEqual([]);
  });
});
