// /mcp: the bank's public documents for AI clients over the Model Context Protocol (RAG-4,
// docs/decisions/0021). Not an operation of api/openapi.yaml: createApp mounts it ahead of the
// contract, with its own body parser, only when document search is on.
//
// Stateless: no session and no sign-in. Each POST carries one JSON-RPC message and gets its
// answer as plain JSON. There is no stream to open or session to end, so GET and DELETE answer
// 405, which tells a client to carry on without them. Every request counts against its address's
// limit first.
import type { IncomingMessage, ServerResponse } from 'node:http';
import express, { Router } from 'express';
import type { Logger } from 'pino';
import type { Clock } from '../clock';
import { createMcpRateLimiter } from './rate-limits';

export const MCP_PATH = '/mcp';

export type McpDoor = {
  /** Answers one MCP request; `body` is the parsed JSON-RPC message. */
  handle(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void>;
};

export function createMcpEndpoint(door: McpDoor, deps: { clock: Clock; logger: Logger }): Router {
  const router = Router();
  const limit = createMcpRateLimiter(deps);
  router.post(MCP_PATH, limit, express.json({ limit: '100kb' }), async (req, res) => {
    await door.handle(req, res, req.body);
  });
  router.all(MCP_PATH, limit, (_req, res) => {
    // JSON-RPC's shape, as MCP clients read it; the id is unknown, so null.
    res
      .status(405)
      .set('Allow', 'POST')
      .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  });
  return router;
}
