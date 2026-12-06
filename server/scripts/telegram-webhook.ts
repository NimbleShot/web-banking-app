// Points Telegram at the deployed server's webhook (RAG-3, docs/decisions/0021), or shows or
// removes it. Reads TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from server/.env; prints
// neither. The server never does this itself.
//
//   npm run telegram:webhook -w server -- set https://<the API's address>
//   npm run telegram:webhook -w server -- info
//   npm run telegram:webhook -w server -- delete
import { Api } from 'grammy';
import { TELEGRAM_WEBHOOK_PATH } from '../src/http/telegram';

async function main(): Promise<void> {
  const token = process.env['TELEGRAM_BOT_TOKEN']?.trim();
  const secret = process.env['TELEGRAM_WEBHOOK_SECRET']?.trim();
  if (!token || !secret)
    throw new Error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in server/.env');
  const api = new Api(token);
  const [command, address] = process.argv.slice(2);
  if (command === 'set') {
    const origin = new URL(address ?? '').origin;
    if (!origin.startsWith('https://')) throw new Error('Give the API address over https');
    await api.setWebhook(`${origin}${TELEGRAM_WEBHOOK_PATH}`, {
      secret_token: secret,
      allowed_updates: ['message'],
      drop_pending_updates: true,
    });
  } else if (command === 'delete') {
    await api.deleteWebhook({ drop_pending_updates: true });
  } else if (command !== 'info') {
    throw new Error('Usage: telegram:webhook set <https address> | info | delete');
  }
  const info = await api.getWebhookInfo();
  console.log({
    url: info.url || '(none: the bot is polled, or idle)',
    pending: info.pending_update_count,
    lastError: info.last_error_message ?? null,
  });
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
