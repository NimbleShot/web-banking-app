// RAG-4: the bank's public documents over MCP (docs/decisions/0021). The SDK's own client talks
// to the app over HTTP on this machine, as any MCP client would; retrieval is real (the
// committed index, the golden questions' vectors), so nothing leaves the process.
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import request from 'supertest';
import { MCP_PATH } from '../src/http/mcp';
import { MCP_REQUEST_LIMIT, MCP_WINDOW_MS } from '../src/http/rate-limits';
import { createLogger } from '../src/logger';
import { readDocuments } from '../src/services/bank-documents';
import type { DocumentSearch } from '../src/services/document-search';
import {
  createDocumentMcp,
  INSTRUCTIONS,
  MAX_QUERY_CHARS,
  UNAVAILABLE,
} from '../src/services/document-mcp';
import { buildTestHarness } from './support/app';
import { ManualClock } from './support/clock';
import { COVERED, golden, goldenSearch, OFF_TOPIC } from './support/documents';

const documents = readDocuments();

type Passage = { document: string; slug: string; section: string; score: number; link: string };

/** The app with the MCP endpoint, its log lines, and the search it uses. */
function mcpApp(search: DocumentSearch = goldenSearch()) {
  const lines: string[] = [];
  const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
  const mcp = createDocumentMcp({ search, documents, clock: new ManualClock(), logger });
  const harness = buildTestHarness({ mcp, logger });
  return { ...harness, lines, search };
}

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

/** The SDK's client, connected to the app listening on a free port of this machine. */
async function connect(app: ReturnType<typeof mcpApp>['app']) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${port}${MCP_PATH}`),
  );
  const client = new Client({ name: 'rag-4-test', version: '1.0.0' });
  await client.connect(transport);
  closers.push(async () => {
    await client.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { client, transport };
}

/** One JSON-RPC message posted as an MCP client would. */
const post = (app: ReturnType<typeof mcpApp>['app'], id = 1) =>
  request(app)
    .post(MCP_PATH)
    .set('Accept', 'application/json, text/event-stream')
    .send({ jsonrpc: '2.0', id, method: 'tools/list' });

describe('RAG-4 an MCP endpoint serves the documents to AI clients', () => {
  it('[RAG-4] lists exactly the two read-only tools and finds passages with document, section, score and link, without a session or sign-in', async () => {
    const { app, lines } = mcpApp();
    const { client, transport } = await connect(app);

    expect(transport.sessionId).toBeUndefined();
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'get_bank_document',
      'search_bank_documents',
    ]);
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);

    const found = await client.callTool({
      name: 'search_bank_documents',
      arguments: { query: COVERED },
    });
    expect(found.isError).toBeFalsy();
    const { passages } = found.structuredContent as { passages: Passage[] };
    expect(passages).toHaveLength(5);
    const expected = golden.questions[0]!.expect;
    expect(expected).toContain(passages[0]!.slug);
    for (const passage of passages) {
      expect(passage).toEqual(
        expect.objectContaining({
          document: expect.any(String),
          section: expect.any(String),
          score: expect.any(Number),
          link: expect.stringMatching(/^https:\/\/parsec-bank\.nimni\.uk\/documents\/[a-z-]+#/),
          text: expect.any(String),
        }),
      );
    }
    // Best first, and the text block repeats the same result for clients that read only text.
    expect(passages.map(({ score }) => score)).toEqual(
      [...passages.map(({ score }) => score)].sort((a, b) => b - a),
    );
    expect(JSON.parse((found.content as { text: string }[])[0]!.text)).toEqual(
      found.structuredContent,
    );

    const fewer = await client.callTool({
      name: 'search_bank_documents',
      arguments: { query: COVERED, limit: 2 },
    });
    expect((fewer.structuredContent as { passages: Passage[] }).passages).toHaveLength(2);

    // The log says what happened, never what was asked.
    const calls = lines.filter((line) => line.includes('"mcp tool call"'));
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('"outcome":"answered"');
    expect(lines.join('\n')).not.toContain(COVERED);
  });

  it('[RAG-4] a question the documents do not cover finds no passages, as a result, not an error', async () => {
    const { app } = mcpApp();
    const { client } = await connect(app);

    const found = await client.callTool({
      name: 'search_bank_documents',
      arguments: { query: OFF_TOPIC },
    });

    expect(found.isError).toBeFalsy();
    expect(found.structuredContent).toEqual({ passages: [] });
  });

  it("[RAG-4] get_bank_document returns a document's full text; an unknown slug gives a tool error naming the documents", async () => {
    const { app } = mcpApp();
    const { client } = await connect(app);
    const fees = documents.find(({ slug }) => slug === 'fee-schedule')!;

    const read = await client.callTool({
      name: 'get_bank_document',
      arguments: { slug: 'fee-schedule' },
    });
    expect(read.isError).toBeFalsy();
    expect(read.structuredContent).toEqual({
      slug: 'fee-schedule',
      title: fees.title,
      updated: fees.updated,
      link: expect.stringMatching(/\/documents\/fee-schedule$/),
      text: fees.text,
    });

    const unknown = await client.callTool({
      name: 'get_bank_document',
      arguments: { slug: 'secret-plans' },
    });
    expect(unknown.isError).toBe(true);
    const message = (unknown.content as { text: string }[])[0]!.text;
    expect(message).toContain('no document with that slug');
    for (const { slug } of documents) expect(message).toContain(slug);
  });

  it('[RAG-4] a query over 500 characters, or an empty one, gives a tool error and nothing is embedded', async () => {
    const search = goldenSearch();
    const { app } = mcpApp(search);
    const { client } = await connect(app);

    for (const query of ['x'.repeat(MAX_QUERY_CHARS + 1), '   ']) {
      const refused = await client.callTool({
        name: 'search_bank_documents',
        arguments: { query },
      });
      expect(refused.isError).toBe(true);
      expect((refused.content as { text: string }[])[0]!.text).toContain('Input validation error');
    }
    const atTheLimit = await client.callTool({
      name: 'search_bank_documents',
      arguments: { query: COVERED.padEnd(MAX_QUERY_CHARS, ' ') },
    });
    expect(atTheLimit.isError).toBeFalsy();
    // Only the one at the limit (trimmed back to the golden question) reached the embedder.
    expect(search.embedder.asked).toEqual([[COVERED]]);
  });

  it("[RAG-4] a failing search gives a tool error without the service's message, and logs only its status and kind", async () => {
    const failing: DocumentSearch = {
      search: () =>
        Promise.reject(
          Object.assign(new Error('upstream said: key sk-test-only-0123 is over quota'), {
            status: 429,
          }),
        ),
    };
    const { app, lines } = mcpApp(failing);
    const { client } = await connect(app);

    const result = await client.callTool({
      name: 'search_bank_documents',
      arguments: { query: COVERED },
    });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: UNAVAILABLE }]);
    const logged = lines.join('\n');
    expect(logged).toContain('"outcome":"failed"');
    expect(logged).toContain('"status":429');
    expect(logged).not.toContain('sk-test-only');
    expect(logged).not.toContain(COVERED);
  });

  it(`[RAG-4] the ${MCP_REQUEST_LIMIT + 1}st request from one address in ${MCP_WINDOW_MS / 60_000} minutes gets 429 with Retry-After, until the window moves on`, async () => {
    const { app, clock } = mcpApp();

    for (let i = 1; i <= MCP_REQUEST_LIMIT; i++) {
      const answer = await post(app, i);
      expect(answer.status).toBe(200);
    }
    const refused = await post(app, MCP_REQUEST_LIMIT + 1);
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual(expect.objectContaining({ code: 'RATE_LIMITED' }));
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    // The method doesn't matter: a GET counts and is refused too.
    expect((await request(app).get(MCP_PATH)).status).toBe(429);

    clock.advance(MCP_WINDOW_MS + 1);
    const again = await post(app, MCP_REQUEST_LIMIT + 2);
    expect(again.status).toBe(200);
    expect(again.body.result.tools).toHaveLength(2);
  });

  it('[RAG-4] GET and DELETE answer 405 with Allow: POST, since there is no session or stream', async () => {
    const { app } = mcpApp();

    for (const answer of [await request(app).get(MCP_PATH), await request(app).delete(MCP_PATH)]) {
      expect(answer.status).toBe(405);
      expect(answer.headers['allow']).toBe('POST');
      expect(answer.body).toEqual({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed' },
        id: null,
      });
    }
  });

  it('[RAG-4] without the MCP door, /mcp is an unknown path', async () => {
    const { app } = buildTestHarness();

    const answer = await post(app);

    expect(answer.status).toBe(404);
  });
});
