# Deploy

The API and the pages run on Render, the data on MongoDB Atlas, and passcode emails go through
Resend's HTTP API ([ADR-0017](decisions/0017-deploy-render-resend-page-csp.md)). [`render.yaml`](../render.yaml)
describes both services. Render builds the API's image from
[`server/Dockerfile`](../server/Dockerfile), the one a local run uses
([ADR-0025](decisions/0025-three-containers-render-builds-the-api.md)), and serves the pages as a
static site. Everything below is done once; after that, every commit to the Blueprint's branch
redeploys. This app's Blueprint follows `main`, so a merged pull request goes live.

## Accounts

1. **Atlas:** a free cluster (M0) in the region nearest Render's (Frankfurt: AWS `eu-central-1`),
   a database user with a generated password, and the connection string
   (`mongodb+srv://…`). The database name in the string is the one the app uses.
2. **Resend:** an API key with sending access, and a verified sending domain (a subdomain such as
   `mail.example.com`, so the records never touch the root domain's own mail). Without a verified
   domain Resend delivers only to the account's own address.
3. **Render:** connect the GitHub repository.

## First deploy

1. In Render, **New → Blueprint**, pick the repository and the branch that holds `render.yaml`.
   Render asks for each `sync: false` value:

   | Service | Variable | Value |
   |---------|----------|-------|
   | `parsec-bank-api` | `MONGODB_URI` | the Atlas connection string |
   | `parsec-bank-api` | `RESEND_API_KEY` | the Resend key |
   | `parsec-bank-api` | `MAIL_FROM` | `Parsec Bank <codes@mail.example.com>`, on the verified domain |
   | `parsec-bank-api` | `CORS_ORIGIN` | `https://parsec-bank.onrender.com` (the static site's address) |
   | `parsec-bank-api` | `LLM_API_URL` | blank: read only with `CHAT_REPLIER=llm` |
   | `parsec-bank-api` | `LLM_MODEL` | the model's name at its provider |
   | `parsec-bank-api` | `LLM_API_KEY` | the provider's API key (set a spending limit on the account) |
   | `parsec-bank-api` | `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` | the Langfuse project's keys, both or neither (docs/decisions/0020) |
   | `parsec-bank-api` | `EMBEDDING_MODEL`, `EMBEDDING_API_KEY` | the embedding model `documents/index.json` was built with, and its service's key (set a spending limit on the account; docs/decisions/0021) |
   | `parsec-bank-api` | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | the bot's token from @BotFather and a generated secret, both or neither; after the deploy, point Telegram at the service with `npm run telegram:webhook -w server -- set https://<the web service's address>` |
   | `parsec-bank` | `VITE_API_URL` | `https://parsec-bank-api.onrender.com` (the web service's address) |

   The two addresses are `https://<service name>.onrender.com` unless the name was taken, in
   which case Render adds a suffix: read the real ones on each service's page, correct the two
   values, and redeploy the static site (its build bakes the API's address in).
2. **Atlas → Network Access:** add the web service's outbound address ranges, from its
   **Connect → Outbound** tab. Render shares these ranges between services in a region and
   announces new ones ahead of time (marked NEW): add those when they appear.
3. The web service's log shows `"msg":"server listening"` with `"nodeEnv":"production"`,
   `"storage":"mongodb"` and `"address":"0.0.0.0"`. A server that starts without
   `NODE_ENV=production` listens on 127.0.0.1 only, so Render finds no port and the deploy fails.

## When a deploy fails

A build that fails, or a server that refuses its settings, leaves the running version in place: the
site keeps working on the old code, so look at the service's **Events** page after a merge. To undo
a deploy that started, revert its pull request.

## The document endpoint for AI clients

With `DOCUMENT_SEARCH=on`, the API serves the public documents over the Model Context Protocol at
`https://<the web service's address>/mcp`: Streamable HTTP, no sign-in, two read-only tools
(`search_bank_documents`, `get_bank_document`). An AI app adds it as a remote MCP server by that
address. To check it after a deploy:

```sh
curl -s https://parsec-bank-api.onrender.com/mcp -X POST \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The answer lists both tools. Each address may make 60 requests in 10 minutes, counted like the
other limits, so the proxy count below matters here too.

## The proxy count

The rate limits count clients by address, so the server must know how many proxies sit in front
of it (`TRUST_PROXY`). It starts at 0, where every client shares one count. Measure it before
sharing the address:

```sh
curl -s https://parsec-bank-api.onrender.com/api/v1/me -H 'X-Forwarded-For: 198.51.100.9' -o /dev/null
```

The request's log line carries `"clientIp"`. Raise `TRUST_PROXY` in `render.yaml` one step at a
time until `clientIp` is this machine's public address. At the right count it is never
`198.51.100.9`: one too many would let any client pick its own address.

Measured on 2026-11-25 (free web service, Frankfurt): the request arrived from `127.0.0.1` with
`X-Forwarded-For: 198.51.100.9, <client>, <Cloudflare edge>, <Render 10.x proxy>`, so
`TRUST_PROXY` is 3. That was before the API ran from a Docker image. If Render changes its routing,
or the service changes its runtime, measure again: a count that is now too high trusts the forged
entry.

## Checks

- `server/postman/live.postman_collection.json` signs in as two accounts made on the live app
  and sends 1 agora each way. Copy `live.postman_environment.example.json` beside it to
  `live.postman_environment.json` (ignored by git: it holds their passwords) and fill it in:

  ```sh
  npx newman@6.2.3 run server/postman/live.postman_collection.json \
    -e server/postman/live.postman_environment.json
  ```

- The pages' content security policy: open the live site with the browser's console showing
  and walk sign-in, the dashboard and a transfer. No "Refused to …" line may appear.
