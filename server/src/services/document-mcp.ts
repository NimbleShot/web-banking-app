// The MCP server behind /mcp (RAG-4, docs/decisions/0021): two read-only tools over the bank's
// public documents, for any AI client, without an account. The client's own model writes the
// answer; this server only finds and returns text.
//
//   search_bank_documents(query, limit?)  the closest passages, as the Telegram bot's search finds them
//   get_bank_document(slug)               one document in full
//
// Built from the documents and the search alone: nothing here can reach an account. Loaded only
// when document search is on (server.ts), so the SDK stays out of the process otherwise.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Clock } from '../clock';
import type { McpDoor } from '../http/mcp';
import { type BankDocument, documentLink, readDocuments } from './bank-documents';
import type { DocumentSearch } from './document-search';

/** The longest query a search takes, as for a Telegram question. */
export const MAX_QUERY_CHARS = 500;
/** Passages a search returns unless asked for fewer or more, and the most it returns. */
export const DEFAULT_PASSAGES = 5;
export const MAX_PASSAGES = 10;

export const SERVER_INFO = { name: 'parsec-bank-documents', version: '1.0.0' };

export const INSTRUCTIONS =
  "Parsec Bank is a fictional online bank in a demonstration app. These tools search and read its public documents: terms, privacy, fees, transfers, security, support and more. Search first, answer from the passages, and give the link of each passage you use. If a search returns nothing, the documents don't cover the question. The tools can't see or change any account.";

export const UNAVAILABLE =
  'The document search is unavailable right now. Please try again shortly.';

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const passageShape = {
  document: z.string().describe("The document's title"),
  slug: z.string().describe("The document's slug, for get_bank_document"),
  section: z.string().describe('The section the passage comes from'),
  score: z.number().describe('Cosine similarity to the query, higher is closer'),
  link: z.string().describe('Where the section can be read'),
  text: z.string(),
};

const documentShape = {
  slug: z.string(),
  title: z.string(),
  updated: z.string().describe('The date of this version, YYYY-MM-DD'),
  link: z.string(),
  text: z.string().describe('The whole document, in Markdown'),
};

/** A tool's answer as structured content, repeated as JSON text for clients that read only text. */
function result<T extends Record<string, unknown>>(structured: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(structured) }],
    structuredContent: structured,
  };
}

function toolError(text: string) {
  return { content: [{ type: 'text' as const, text }], isError: true };
}

export function createDocumentMcp(deps: {
  search: DocumentSearch;
  documents: readonly BankDocument[];
  clock: Clock;
  logger: Logger;
}): McpDoor {
  const bySlug = new Map(deps.documents.map((document) => [document.slug, document]));
  const catalog = deps.documents.map(({ slug, title }) => `${slug} (${title})`).join(', ');

  // Never the query or the slug asked for: a public door logs what happened, not what was said.
  const log = (fields: object) => deps.logger.info(fields, 'mcp tool call');

  function buildServer(): McpServer {
    const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

    server.registerTool(
      'search_bank_documents',
      {
        title: "Search Parsec Bank's public documents",
        description:
          "Finds the passages of Parsec Bank's public documents closest in meaning to a question, best first. Each passage has its document, section, similarity score, link and text. Ask in plain words, one topic per search. An empty list means the documents don't cover it.",
        inputSchema: {
          query: z
            .string()
            .trim()
            .min(1)
            .max(MAX_QUERY_CHARS)
            .describe('The question or topic, in plain words'),
          limit: z
            .number()
            .int()
            .min(1)
            .max(MAX_PASSAGES)
            .optional()
            .describe(`How many passages to return, ${DEFAULT_PASSAGES} if not given`),
        },
        outputSchema: { passages: z.array(z.object(passageShape)) },
        annotations: READ_ONLY,
      },
      async ({ query, limit }, extra) => {
        const started = deps.clock.now().getTime();
        const ms = () => deps.clock.now().getTime() - started;
        try {
          const hits = await deps.search.search(query, {
            limit: limit ?? DEFAULT_PASSAGES,
            signal: extra.signal,
          });
          log({ tool: 'search_bank_documents', outcome: 'answered', hits: hits.length, ms: ms() });
          return result({
            passages: hits.map(({ title, slug, section, score, link, text }) => ({
              document: title,
              slug,
              section,
              score: Math.round(score * 1000) / 1000,
              link,
              text,
            })),
          });
        } catch (error) {
          // The status and kind only: an embedding service's message is not the caller's business.
          const { status, name } = error as { status?: number; name?: string };
          log({ tool: 'search_bank_documents', outcome: 'failed', status, kind: name, ms: ms() });
          return toolError(UNAVAILABLE);
        }
      },
    );

    server.registerTool(
      'get_bank_document',
      {
        title: "Read one of Parsec Bank's public documents",
        description: `Returns one of Parsec Bank's public documents in full, by its slug. The documents: ${catalog}.`,
        inputSchema: {
          slug: z.string().trim().min(1).max(100).describe('The slug, e.g. fee-schedule'),
        },
        outputSchema: documentShape,
        annotations: READ_ONLY,
      },
      ({ slug }) => {
        const document = bySlug.get(slug);
        if (!document) {
          log({ tool: 'get_bank_document', outcome: 'unknown-slug' });
          return toolError(`There is no document with that slug. The documents: ${catalog}.`);
        }
        log({ tool: 'get_bank_document', outcome: 'answered' });
        const { title, updated, text } = document;
        return result({ slug, title, updated, link: documentLink(slug), text });
      },
    );

    return server;
  }

  return {
    async handle(req, res, body) {
      // Stateless: a server and a transport per request, so no request can see another's state.
      const server = buildServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    },
  };
}

/** The server's door: every committed document, and the search the Telegram bot uses. */
export function buildMcpDoor(deps: {
  search: DocumentSearch;
  clock: Clock;
  logger: Logger;
}): McpDoor {
  return createDocumentMcp({ ...deps, documents: readDocuments() });
}
