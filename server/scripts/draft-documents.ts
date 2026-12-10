// Drafts the bank's public documents (RAG-1, docs/decisions/0021) from documents/facts.md with the
// assistant's language model (LLM_MODEL, LLM_API_KEY from server/.env), one call per document.
// Run once by hand and commit the result; tests and CI never run it.
//
//   npm run draft:documents -w server                  drafts the documents that don't exist yet
//   npm run draft:documents -w server -- --force       redrafts all of them
//   npm run draft:documents -w server -- --only a,b    drafts only these slugs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, SystemMessage, type AIMessage } from '@langchain/core/messages';
import { DOCUMENTS_DIR } from '../src/services/bank-documents';
import { ANTHROPIC_API_URL } from '../src/services/create-assistant';

const DOCUMENT_DATE = '2026-12-06';
const AT_ONCE = 4;

export const NOTICE =
  '> Parsec Bank is a fictional bank in a demonstration app. This document is a sample: it is not an\n' +
  "> offer, a contract or legal advice, and the bank's money is not real.";

type Entry = { slug: string; title: string; covers: string };

/** The documents, each with what it covers. The fact sheet supplies every fact. */
export const CATALOG: readonly Entry[] = [
  {
    slug: 'terms-of-service',
    title: 'Terms of Service',
    covers:
      "who may use the service, the account, the customer's and the bank's obligations, what the service does not offer, suspension and closure, liability in general terms, changes to the terms with notice, governing law",
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    covers:
      'what data is collected and why, that personal data is never sold, rented or shared with advertisers, the processors (hosting, database, email, language model, embeddings for the document searches of both assistants, tracing) and where they are, the assistants and what they record, Telegram, cookies in one line, retention in brief, data rights and how to use them',
  },
  {
    slug: 'cookie-policy',
    title: 'Cookie Policy',
    covers:
      "that the app sets no cookies and has no analytics or advertising trackers, how the session is kept in the browser tab's session storage and when it ends, self-hosted fonts, what this means for the visitor",
  },
  {
    slug: 'account-opening',
    title: 'Opening an Account',
    covers:
      'eligibility, the sign-up details asked for, password rules, email verification with a passcode and its rules, the phone number, lapsed sign-ups, the starting demo balance',
  },
  {
    slug: 'fee-schedule',
    title: 'Fee Schedule',
    covers:
      'every service and its fee (all free), interest, what is not offered so has no fee, changes to fees with notice',
  },
  {
    slug: 'transfers-and-limits',
    title: 'Transfers and Limits',
    covers:
      'how to send money, the amount rules, smallest and largest transfer, balance and other refusals, speed and hours, finality, the one-time key against double sends, what each side sees, live notifications, what kinds of transfer are not available',
  },
  {
    slug: 'security-practices',
    title: 'Security Practices',
    covers:
      'how passwords and passcodes are protected, encryption in transit, sessions and their length, sign-in limits, what the bank will never ask for, how the customer can keep the account safe',
  },
  {
    slug: 'fraud-and-scams',
    title: 'Fraud and Scam Awareness',
    covers:
      'common scams (impersonation, fake support, passcode phishing, urgent payment requests, fake Telegram accounts), the bank never asking for a passcode, checking the recipient before sending, finality of transfers, what to do and who to tell',
  },
  {
    slug: 'disputes-and-unauthorised-transfers',
    title: 'Disputes and Unauthorised Transfers',
    covers:
      "what counts as unauthorised, how and by when to report, what the bank does and in what time, why money can't simply be reversed, lost access or a suspected compromise",
  },
  {
    slug: 'complaints',
    title: 'Complaints Procedure',
    covers:
      'how to complain, what to include, the acknowledgement and final-answer times, escalation to the ombudsman',
  },
  {
    slug: 'accessibility',
    title: 'Accessibility Statement',
    covers:
      'the accessibility target, what the app already does (reduced motion, focus, error messages in words), known limits stated generally, how to report a problem',
  },
  {
    slug: 'data-retention',
    title: 'Data Retention and Deletion',
    covers:
      'what is kept and for how long while the account is open and after closure, assistant conversations and Start over, records in the tracing service, how to ask for deletion',
  },
  {
    slug: 'ai-assistant-notice',
    title: 'AI Assistant Notice',
    covers:
      "the signed-in banking assistant (what it can and can't do, that it can search these documents and link their pages, drafts, its message limit, stored conversation and Start over) and the public document assistant on Telegram and MCP (answers from these documents only, its limits), mistakes, which providers process the text, recording for quality",
  },
  {
    slug: 'acceptable-use',
    title: 'Acceptable Use Policy',
    covers:
      "what customers and document-assistant users must not do (abuse, automated attacks, impersonation, trying to make the assistants reveal or do things they shouldn't, using the demo for real payments), rate limits as a protection, consequences",
  },
  {
    slug: 'account-closure',
    title: 'Closing an Account and Inactive Accounts',
    covers:
      'how to close an account by email, the time it takes, the demo balance not being paid out, inactive accounts and the warning, what happens to the data',
  },
  {
    slug: 'customer-support',
    title: 'Customer Support',
    covers:
      'how to reach support, hours, reply times, what to include, what support will never ask for, where to find answers first (these documents, the document assistant in the web app chat and on Telegram)',
  },
  {
    slug: 'service-availability',
    title: 'Service Availability and Maintenance',
    covers:
      "when the service is available, planned maintenance and its notice, the hosting pausing when idle and the slow first request, what to do if a transfer's answer was lost",
  },
  {
    slug: 'balances-and-interest',
    title: 'Balances and Interest',
    covers:
      "the single shekel account, the starting demo balance, how the balance and the newest transactions are shown, no interest, no overdraft, demo money that can't be withdrawn",
  },
  {
    slug: 'faq',
    title: 'Frequently Asked Questions',
    covers:
      'about 15 short questions and answers across sign-up, passcodes, sign-in, sessions, transfers, fees, the assistants, privacy and support; each question as a "### " heading under a few "## " topic sections',
  },
  {
    slug: 'glossary',
    title: 'Glossary',
    covers:
      'plain definitions of the terms customers meet: account, balance, agorot, transfer, recipient, one-time key, passcode, session, sign-up, verification, banking assistant, document assistant, transfer draft, MCP, Start over; grouped under a few "## " sections',
  },
];

const INSTRUCTIONS = (
  facts: string,
) => `You write the public documents of Parsec Bank, a fictional online bank in a demonstration app.

The fact sheet below is your only source of facts.
1. Use only facts from the sheet. When the document needs a detail the sheet doesn't give, stay general: never invent numbers, fees, time limits, dates, names, addresses, phone numbers, web addresses, products or laws.
2. Never contradict the sheet. Don't describe a feature the sheet doesn't have (cards, loans, international transfers, in-app account closure…) except to say it isn't offered.
3. Write for customers in plain, precise English: short paragraphs and bullet lists, no tables.
4. Output Markdown only, starting directly with the first section heading. Each section starts with "## " and a numbered, descriptive heading ("## 1. Who can open an account"). Use "### " only where the brief asks or a section needs it. No "# " title, no front matter, no disclaimer, nothing about how the document was written.
5. Between 500 and 900 words, in 5 to 8 sections.

<fact_sheet>
${facts}
</fact_sheet>`;

/** The words of a reply, without thinking blocks. */
function textOf(message: AIMessage): string {
  if (typeof message.content === 'string') return message.content;
  return message.content
    .map((block) => (block.type === 'text' && 'text' in block ? String(block.text) : ''))
    .join('');
}

/** The model's body made into a document: front matter, title, notice, sections. */
export function documentFile(entry: Entry, body: string): string {
  const sections = body
    .trim()
    .replace(/^# [^\n]*\n+/, '')
    .trim();
  const headings = sections.match(/^## /gm)?.length ?? 0;
  if (!sections.startsWith('## ') || headings < 4) {
    throw new Error(`${entry.slug}: expected at least 4 "## " sections, got ${headings}`);
  }
  return [
    '---',
    `title: ${entry.title}`,
    `slug: ${entry.slug}`,
    `updated: ${DOCUMENT_DATE}`,
    '---',
    '',
    `# ${entry.title}`,
    '',
    NOTICE,
    '',
    sections,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const onlyAt = args.indexOf('--only');
  const only = onlyAt >= 0 ? new Set((args[onlyAt + 1] ?? '').split(',')) : undefined;
  const model = process.env['LLM_MODEL']?.trim();
  const apiKey = process.env['LLM_API_KEY']?.trim();
  if (!model || !apiKey) throw new Error('Set LLM_MODEL and LLM_API_KEY in server/.env');

  const facts = readFileSync(path.join(DOCUMENTS_DIR, 'facts.md'), 'utf8');
  const chat = new ChatAnthropic({
    model,
    apiKey,
    anthropicApiUrl: ANTHROPIC_API_URL,
    maxTokens: 8000,
    maxRetries: 2,
  });
  const todo = CATALOG.filter(
    (entry) =>
      (!only || only.has(entry.slug)) &&
      (force || !existsSync(path.join(DOCUMENTS_DIR, `${entry.slug}.md`))),
  );
  console.log(`drafting ${todo.length} of ${CATALOG.length} documents with ${model}`);

  let next = 0;
  let failed = 0;
  const worker = async (): Promise<void> => {
    for (let entry = todo[next++]; entry; entry = todo[next++]) {
      const started = Date.now();
      try {
        const reply = await chat.invoke([
          new SystemMessage(INSTRUCTIONS(facts)),
          new HumanMessage(`Write the document "${entry.title}". It covers: ${entry.covers}.`),
        ]);
        const file = documentFile(entry, textOf(reply));
        writeFileSync(path.join(DOCUMENTS_DIR, `${entry.slug}.md`), file);
        const words = file.split(/\s+/).length;
        const usage = reply.usage_metadata;
        console.log(
          `${entry.slug}: ${words} words, ${Date.now() - started} ms, tokens in ${usage?.input_tokens} out ${usage?.output_tokens}`,
        );
      } catch (error) {
        failed += 1;
        const status = (error as { status?: number }).status;
        console.log(`${entry.slug}: FAILED (${status ?? (error as Error).message})`);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  if (failed > 0) process.exitCode = 1;
}

if (require.main === module) void main();
