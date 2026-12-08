// POST /telegram/webhook: where Telegram delivers the document bot's messages (RAG-3,
// docs/decisions/0021). Not an operation of api/openapi.yaml: createApp mounts it ahead of the
// contract, with its own body parser, only when the bot is configured.
//
// Telegram sends the secret given when the webhook was set in a header on every delivery; a
// request without it is refused before its body is even read. An accepted update is answered at
// once and handled afterwards, so a slow model never makes Telegram time out and resend it.
import { timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import type { Logger } from 'pino';
import { problem, sendProblem } from './problem';

export const TELEGRAM_WEBHOOK_PATH = '/telegram/webhook';
export const TELEGRAM_SECRET_HEADER = 'x-telegram-bot-api-secret-token';

export type TelegramDoor = {
  /** The secret Telegram sends in TELEGRAM_SECRET_HEADER (TELEGRAM_WEBHOOK_SECRET). */
  secret: string;
  /** Handles one update; its failures are logged, never answered. */
  handle(update: unknown): Promise<void>;
};

function sameSecret(sent: string | undefined, secret: string): boolean {
  if (sent === undefined) return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createTelegramWebhook(door: TelegramDoor, logger: Logger): Router {
  const router = Router();
  router.post(
    TELEGRAM_WEBHOOK_PATH,
    (req, res, next) => {
      if (sameSecret(req.get(TELEGRAM_SECRET_HEADER), door.secret)) {
        next();
        return;
      }
      sendProblem(res, problem(401, 'UNAUTHORIZED', 'Sign in required'));
    },
    express.json({ limit: '100kb' }),
    (req, res) => {
      // An empty object: Telegram would run a method named in the answer's body.
      res.json({});
      door.handle(req.body).catch((error: unknown) => {
        logger.warn({ kind: (error as Error).name }, 'telegram update failed');
      });
    },
  );
  return router;
}
