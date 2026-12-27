# Tech stack and tools

Researched 2026-11-13; every version below matched npm `latest` that day. Re-checked with
`npm outdated` before each phase. "Fixed" means the worksheet requires it. "Recommended" is a
default that a later ADR confirms or overturns; the toolchain and the contract enforcement are
already settled by ADR.

## Installed in this repo

The ledger of what this project actually installs or runs, kept so nothing arrives unrecorded.
**Every install adds a row in the same commit**: npm packages, tools run through a pinned `npx`,
and system packages or binaries the project depends on. A removal deletes the row.

| Package / tool | Kind | Version | Workspace | Phase | Why |
|----------------|------|---------|-----------|-------|-----|
| `typescript` | dev | ~6.0 (6.0.3) | root | P01 | Type-checks every workspace (`tsc --noEmit` in `check`). Pinned below 7 for typescript-eslint |
| `prettier` | dev | ^3.10 (3.10.1) | root | P01 | Formatting of code, JSON and YAML; `format:check` in `check`. Markdown is left as written |
| `eslint` | dev | ^10.14 (10.14.0) | root | P01 | Linting, flat config in `eslint.config.mjs` |
| `@eslint/js` | dev | ^10.0 (10.0.1) | root | P01 | ESLint's recommended JavaScript rules |
| `typescript-eslint` | dev | ^8.72 (8.72.2) | root | P01 | TypeScript parser and rules for ESLint |
| `globals` | dev | ^17.14 (17.14.0) | root | P01 | Node global names for ESLint |
| `@redocly/cli` | dev | ^2.78 (2.78.0) | root | P01 | Lints `api/openapi.yaml` (`lint:api`, `recommended-strict`: warnings fail) |
| `openapi-typescript` | npx | 7.13.0 | root | P01 | `gen:api`: TypeScript types from the contract. Run through `npx` because it peers TS 5 |
| `openapi-to-postmanv2` | npx | 6.4.3 | root | P01 | `check:postman`: imports the contract the way Postman does and counts one request per operation |
| `@mermaid-js/mermaid-cli` | npx | 12.2.0 | root | P01 | `check:diagrams`: renders the sequence diagrams in `docs/diagrams/` (run with `PUPPETEER_SKIP_DOWNLOAD=1`, so it drives the local Chrome) |
| `newman` | npx | 6.2.3 | root | P02 | `test:api`: runs the Postman flow collection in `server/postman/` against a started server; also run in CI |
| `google-chrome` | system | stable (`/usr/bin/google-chrome` by default) | — | P01 | The headless browser mermaid-cli renders with; another path goes in `PUPPETEER_EXECUTABLE_PATH` |
| `express` | runtime | ^5.3 (5.3.0) | server | P02 | The HTTP server |
| `express-openapi-validator` | runtime | ^5.6 (5.6.2) | server | P02 | Validates every request against `api/openapi.yaml`, and every response in tests ([ADR-0006](decisions/0006-contract-enforcement-and-api-conventions.md)) |
| `pino` | runtime | ^10.4 (10.4.0) | server | P02 | JSON logs, with the Authorization and Cookie headers redacted |
| `pino-http` | runtime | ^11.0 (11.0.0) | server | P02 | One log line per request, through the same logger |
| `helmet` | runtime | ^8.3 (8.3.0) | server | P02 | Security headers on every answer, errors included (SEC-3) |
| `cors` | runtime | ^2.8 (2.8.6) | server | P02 | Lets only the front-end origin (`CORS_ORIGIN`) read answers and send preflights (SEC-3) |
| `express-rate-limit` | runtime | ^8.7 (8.7.4) | server | P02 | Per-client-address limits: 10 failed credential checks / 15 min and 20 email-sending requests / hour, in process memory ([ADR-0011](decisions/0011-per-client-rate-limits.md), SEC-2) |
| `argon2` | runtime | ^0.45 (0.45.2) | server | P02 | Hashes passwords with argon2id, 19 MiB, t=2, p=1 (SEC-1, [ADR-0010](decisions/0010-argon2id-passwords-and-jose-tokens.md)). Native module with prebuilt binaries |
| `jose` | runtime | ^6.2 (6.2.17) | server | P02 | Signs the HS256 access tokens ([ADR-0010](decisions/0010-argon2id-passwords-and-jose-tokens.md)). ESM-only: Jest compiles it through `transformIgnorePatterns` (gotcha 14) |
| `mongoose` | runtime | ^9.12 (9.12.2) | server | P03 | The MongoDB repositories when `MONGODB_URI` is set: schemas, indexes and the transfer's transaction ([ADR-0013](decisions/0013-mongodb-storage-layout-and-atomic-steps.md)). Brings the `mongodb` driver 7.8 |
| `jest` | dev | ^30.5 (30.5.2) | server | P02 | Test runner ([ADR-0005](decisions/0005-toolchain-jest-swc-commonjs.md)); `npm test` in `check` |
| `@jest/globals` | dev | ^30.5 (30.5.2) | server | P02 | Typed `describe`/`it`/`expect` imports instead of ambient globals |
| `@swc/jest` | dev | ^0.2.39 (0.2.39) | server | P02 | Strips TypeScript types for Jest; types are checked by `tsc` instead |
| `@swc/core` | dev | ^1.16 (1.16.22) | server | P02 | The compiler `@swc/jest` drives |
| `supertest` | dev | ^7.3 (7.3.2) | server | P02 | Calls the app over HTTP in tests without opening a port |
| `tsx` | dev | ^4.23 (4.23.15) | server | P02 | `npm run dev -w server`: runs the TypeScript server and restarts it on change |
| `@types/express` | dev | ^5.0 (5.0.6) | server | P02 | Express types |
| `@types/node` | dev | ^24.19 (24.19.2) | server | P02 | Node 24 types |
| `@types/supertest` | dev | ^7.2 (7.2.1) | server | P02 | Supertest types |
| `@types/cors` | dev | ^2.8 (2.8.19) | server | P02 | `cors` types |
| `socket.io` | runtime | ^4.8 (4.8.4) | server | P07 | Live notifications on the API's port: the access token in the handshake, one room per user ([ADR-0018](decisions/0018-live-transfer-notifications.md), RT-1, RT-2) |
| `socket.io-client` | dev | ^4.8 (4.8.4) | server | P07 | Connects to a real server in the live-connection tests, as the page does |
| `openai` | runtime | ^7.65 (7.65.0) | server | P08 | The help chat's model replies over the Chat Completions protocol, streamed, with `CHAT_REPLIER=llm` ([ADR-0019](decisions/0019-chat-streamed-replies-from-a-replaceable-replier.md), CB-2). No dependencies of its own; its peers are optional. The key and address are always passed, so it never reads `OPENAI_*` variables |
| `@langchain/core` | runtime | 1.5.2 (exact) | server | P09 | The assistant's messages, tools (`tool()` with a JSON Schema, no Zod) and chat-model base ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-1). Pinned exactly: the LangChain packages move weekly. Brings `langsmith`, which stays off: no `LANGSMITH_*` variable is set |
| `@langchain/langgraph` | runtime | 1.7.7 (exact) | server | P09 | The assistant's graph: a model node, a tools node and the edge between them ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-3) |
| `@langchain/anthropic` | runtime | 1.6.7 (exact) | server | P09 | The assistant's model at the provider's own API with `CHAT_REPLIER=assistant` ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-1). The key and model are always passed; brings `@anthropic-ai/sdk` |
| `@langchain/langgraph-checkpoint-mongodb` | runtime | 1.5.2 (exact) | server | P09 | Stores each user's conversation after every step ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-3). Brings its own `mongodb` 6 driver; it is handed the app's 7.x client, which it uses unchanged |
| `@langfuse/langchain` | runtime | 6.2.0 (exact) | server | P09 | The callback that turns each assistant run into a Langfuse trace ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-4) |
| `@langfuse/otel` | runtime | 6.2.0 (exact) | server | P09 | Exports the trace spans to Langfuse Cloud, only when both keys are set ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-4). Its peers (`@opentelemetry/core`, `sdk-trace-base`, the OTLP exporter below 0.300) come with it |
| `@opentelemetry/api` | runtime | 1.9.1 (exact) | server | P09 | The tracing API the Langfuse packages share. 1.10 is too new for `@opentelemetry/core` 2.12, which wants below 1.10 |
| `grammy` | runtime | 1.48.0 (exact) | server | P14 | The Telegram bot that answers from the public documents ([ADR-0021](decisions/0021-public-documents-searched-by-meaning.md), RAG-3): handles the webhook's updates, polls locally, and lets tests catch every call to Telegram with an API transformer. Brings `node-fetch` 2 |
| `@modelcontextprotocol/sdk` | runtime | 1.32.2 (exact) | server | P14 | The public MCP endpoint over the documents ([ADR-0021](decisions/0021-public-documents-searched-by-meaning.md), RAG-4): `McpServer` with two read-only tools behind the stateless Streamable HTTP transport; tests drive it with the SDK's own client. Brings `hono`, `@hono/node-server`, `eventsource`, `pkce-challenge` (ESM-only, see gotcha 28), `zod-to-json-schema` and its own `ajv`. Its `cross-spawn` (stdio transports only, unused here) was already in the tree |
| `zod` | runtime | 4.6.7 (exact) | server | P14 | The MCP tools' input and output schemas: the SDK takes zod shapes, checks arguments with them and publishes them as JSON Schema. The same version was already in the tree through other packages |
| `@opentelemetry/sdk-trace-node` | runtime | 2.12.0 (exact) | server | P09 | The tracer provider that carries the Langfuse span processor ([ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md), AI-4). Not `@opentelemetry/sdk-node` 0.302, which is outside `@langfuse/otel`'s peer range |
| `mongodb-memory-server` | dev | ^11.3 (11.3.0) | server | P03 | A throwaway MongoDB replica set for the Mongo tests and `test:api` (transactions need a replica set) |
| `mongod` | system | 8.2.6 (`mongodb-memory-server`'s default) | — | P03 | Downloaded on first use (~120 MB) into `~/.cache/mongodb-binaries`, locally and on the CI runner |
| `node:24-slim` | image | 24 (24.24.0) | server, client | P10 | Builds both images and runs the API's ([ADR-0025](decisions/0025-three-containers-render-builds-the-api.md), DK-1). Debian, not Alpine: the same C library as development, CI and Render |
| `nginx:1.30-alpine` | image | 1.30 (1.30.9) | client | P10 | The website's container: serves the built pages and passes the API's paths on (DK-1). Local runs only |
| `mongo:8.2` | image | 8.2 (8.2.12) | — | P10 | The local run's database, a replica set of one (DK-1). The same release line as the tests' `mongod` |
| `react` | runtime | ^19.3 (19.3.1) | client | P05 | The UI library |
| `react-dom` | runtime | ^19.3 (19.3.1) | client | P05 | Renders React in the browser |
| `react-router` | runtime | ^8.5 (8.5.2) | client | P05 | Client-side routes, in data mode. Never `react-router-dom` (gotcha 10) |
| `@fontsource-variable/inter` | runtime | ^5.3 (5.3.0) | client | P05 | The design's body font, self-hosted ([ADR-0014](decisions/0014-client-plain-css-few-libraries.md)) |
| `@fontsource-variable/jetbrains-mono` | runtime | ^5.3 (5.3.0) | client | P05 | The design's label font, self-hosted |
| `@fontsource-variable/unbounded` | runtime | ^5.3 (5.3.0) | client | P05 | The design's heading font, self-hosted |
| `vite` | dev | ^8.3 (8.3.8) | client | P05 | The dev server, with `/api` proxied to the API, and the production build (in `check`) |
| `@vitejs/plugin-react` | dev | ^6.3 (6.3.0) | client | P05 | JSX and fast refresh for Vite |
| `@types/react` | dev | ^19.3 (19.3.0) | client | P05 | React types |
| `@types/react-dom` | dev | ^19.3 (19.3.0) | client | P05 | React DOM types |
| `eslint-plugin-react-hooks` | dev | ^7.1 (7.1.1) | client | P05 | Lints the rules of hooks |
| `eslint-plugin-react-refresh` | dev | ^0.5 (0.5.8) | client | P05 | Keeps component files compatible with fast refresh |
| `create-vite` | npx | 9.3.4 | client | P05 | The reference template for `client/` (`--template react-ts --eslint`), run once. TypeScript and ESLint stay at the repo root, so there is one copy of each |
| `socket.io-client` | runtime | ^4.8 (4.8.4) | client | P07 | The page's live connection: one per signed-in visit, the token in the handshake ([ADR-0018](decisions/0018-live-transfer-notifications.md), RT-3, RT-4) |
| `openapi-fetch` | runtime | ^0.17 (0.17.0) | client | P05 | API calls typed from the generated contract ([ADR-0006](decisions/0006-contract-enforcement-and-api-conventions.md)) |
| `jest` | dev | ^30.5 (30.5.2) | client | P05 | Unit tests of the form, passcode and money rules; `npm test` in `check` |
| `@jest/globals` | dev | ^30.5 (30.5.2) | client | P05 | Typed `describe`/`it`/`expect` imports |
| `@swc/jest` | dev | ^0.2.39 (0.2.39) | client | P05 | Strips TypeScript types for Jest |
| `@swc/core` | dev | ^1.16 (1.16.22) | client | P05 | The compiler `@swc/jest` drives |
| `cypress` | dev | ^16.3 (16.3.0) | client | P05 | Browser tests against the real app (`npm run test:e2e`). CI skips its binary until the browser tests join CI |
| `xvfb`, `libgbm-dev`, `libnotify-dev` | system | Ubuntu 24.04 packages | — | P05 | The virtual display and libraries Cypress needs on a headless Linux machine |
| Google Chrome | system | 154 (already on the machine) | — | P05 | The browser `npm run test:e2e` runs in (gotcha 19). Needed wherever the browser tests run. |

Kinds: `dev` (devDependency) · `runtime` (dependency) · `npx` (pinned, never installed) ·
`system` (apt package or binary on the server or CI runner).

## At a glance

```
 Browser ──── React SPA (Vite, TS) ────────────────── Render static site
    │  HTTPS: REST + JSON           │  WebSocket (Socket.IO)
    ▼                               ▼
 Express API (Node, TS) ── Socket.IO server ───────── Render web service
    │            │             │            │
 MongoDB      Email/SMS      OpenAI via    Langfuse
 (Atlas M0)   (Resend /      LangGraph     (traces)
 via Mongoose  Twilio)       agent
                                   Jitsi (JaaS) video: browser ⇄ 8x8 servers,
                                   room and tokens handed out by the API,
                                   the help desk emailed a link
```

## Layer by layer

### Runtime and language
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| Node.js | **Fixed** | 24 LTS (installed here: 24.13.1), or 26 (LTS since 28 Oct 2026) | Pin it with `.nvmrc` and `engines`, so Render, Docker and your laptop all run the same version. Node 20 reached end of life in April 2026 |
| TypeScript | Worksheet prerequisite | **6.0.x, not 7** | TS 7 (the Go rewrite) is `latest` (7.0.2), but on 13 Nov 2026 `typescript-eslint` accepts `<6.1` and `ts-jest` accepts `<7`, and the TypeScript language server needs TS 6. Pin `typescript@~6.0` (6.0.3) until they catch up |
| Running TS in dev | Recommended: `tsx watch` | 4.23 | Node 24+ can also run `.ts` directly (type stripping), but only with erasable syntax: no `enum`, explicit `.ts` import extensions. `tsx` has fewer surprises. Type-check with `tsc --noEmit` |
| Monorepo | Recommended: **npm workspaces** (`api`, `server`, `client`), no Turborepo | npm 11.8 | pnpm 11+ blocks dependency install scripts by default (breaks Cypress, mongodb-memory-server, argon2 until allow-listed) and ignores the `pnpm` field most tutorials use |

### Backend
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| Express | **Fixed** | 5.3 | Express 5: a rejected promise in an async handler goes to your error middleware by itself (no try/catch wrapper needed). Wildcard routes changed syntax (`/*splat`). Most tutorials online are still Express 4 |
| Validation | Requests validated against `openapi.yaml` by `express-openapi-validator` ([ADR-0006](decisions/0006-contract-enforcement-and-api-conventions.md)); **Zod** for env config; client forms use small hand-written checks ([ADR-0014](decisions/0014-client-plain-css-few-libraries.md)) | 4.6 | Zod covers email format (`z.email()`). The client accepts Israeli mobile numbers and sends E.164 (`+972…`) |
| Passwords | Decided ([ADR-0010](decisions/0010-argon2id-passwords-and-jose-tokens.md)): `argon2`, argon2id at OWASP's minimum (19 MiB, 2 iterations) | 0.45 | Hash, never encrypt. bcrypt (6.0), set aside, silently uses only the first 72 bytes of a password |
| JWT | Decided ([ADR-0010](decisions/0010-argon2id-passwords-and-jose-tokens.md)): `jose` (typed, no dependencies, also does RS256 for Jitsi) | 6.2 | ESM-only: see gotcha 14. `jsonwebtoken` (9.0) was set aside |
| Security middleware | `helmet`, `cors`, `express-rate-limit` | 8.3 / 2.8 / 8.7 | Rate limits per client IP: [ADR-0011](decisions/0011-per-client-rate-limits.md) |
| Logging | `pino` + `pino-http` | 10.4 / 11.0 | JSON request logs, one line per response, with the `Authorization` and `Cookie` headers and the two server secrets redacted by explicit path. Request and response bodies are never logged, so passwords, passcodes and tokens stay out; a sweep test over the whole flow checks every log line and response for them (SEC-5) |
| API docs | Hand-written `openapi.yaml` (OpenAPI 3.1, not 3.2) served by `swagger-ui-express` | 5.0 | Phase 1 asks for the API in Swagger before any code, so write the spec by hand ("design-first"). `zod-to-openapi` would be "code-first", the opposite of what phase 1 teaches |
| Contract checks | Decided ([ADR-0006](decisions/0006-contract-enforcement-and-api-conventions.md)): `@redocly/cli` (lint), `express-openapi-validator` (requests always, responses in tests), `openapi-typescript` + `openapi-fetch` (client types) | 2.78 / 5.6 / 7.13 / 0.17 | express-openapi-validator supports OAS 3.1 and Express 5. `openapi-typescript` peers TS `^5`, so run it through a pinned `npx` instead of a workspace devDependency. `jest-openapi` is abandoned (last release 2022) |
| API client | **Postman** (fixed), run headless with **newman** | newman 6.2 | Import `openapi.yaml` → Postman generates the whole collection. Use an environment variable for the base URL and a script that stores the JWT after login. `newman run` runs the collection from the command line and in CI |

### Data
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| MongoDB | **Fixed**, hosted on **Atlas M0** (free) | server 8.x/9.x, driver 7.9 | M0 is a 3-node replica set, so **multi-document transactions work**. Free limits: 512 MB, 100 ops/sec, idle clusters can be paused |
| Mongoose | **Fixed** | 9.12 | Use `connection.transaction()` for the transfer. Has TypeScript support (`InferSchemaType`) |
| Local DB | Docker `mongo` image **started as a single-node replica set** | 8.2 | A plain `mongo` container is a standalone server, and **transactions fail on standalone**. [`compose.yaml`](../compose.yaml) starts it with `--replSet rs0`, and its first health check runs `rs.initiate()` |

### Verification messages (OTP)
| Option | Cost | Gotcha |
|--------|------|--------|
| **Email via an HTTP API: Resend** (`resend` 6.38) or Brevo | Free tier | **Recommended if deploying to Render free.** Render's free web services block outbound SMTP ports 25/465/587 since Sept 2025 (Railway's free/hobby plans too). So Nodemailer + Gmail works on your laptop and then times out in production |
| Email via **Nodemailer** + SMTP (`nodemailer` 10.5) | Free (Gmail app password, or Ethereal for fake test inboxes) | Fine locally. In production it needs a paid Render instance or an SMTP provider over HTTP. Worth learning anyway: it's in the keywords |
| **SMS via Twilio** (`twilio` 6.3) | Trial credit | A trial account can only text numbers you verified in the Twilio console (up to 5). Messages carry a "Sent from a Twilio trial account" prefix. Verify API adds ~$0.05 per verification on top of SMS cost. Twilio Verify can generate and check the code itself, but the worksheet says *you* send 6 random digits |

Whichever channel you pick: generate the code with `crypto.randomInt` (not `Math.random`), store
only a **hash** of it with an expiry, count wrong attempts, and limit re-sends.

### Front end
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| React | **Fixed** | 19.3 | — |
| Build tool | **Vite** (`npm create vite@latest client -- --template react-ts --eslint`) | 8.3 | Without `--eslint`, create-vite 9 scaffolds TS 7 with Oxlint. Create React App is dead. Use a dev proxy (`server.proxy`) so `/api` calls go to Express without CORS during development. To reach the dev server from another machine, set `server.host` and add that host name to `server.allowedHosts` |
| UI kit | None: plain CSS with design tokens ([ADR-0014](decisions/0014-client-plain-css-few-libraries.md)) | — | Material UI 9 was considered and set aside: the custom design would override it on nearly every element |
| Routing | **React Router** | 8.5 | Install `react-router@8`. **Never `react-router-dom`**: it still exists on npm and resolves to v7 (7.18). "Data mode" (`createBrowserRouter`) suits a Vite SPA. Protected routes = a layout route that redirects when not logged in |
| Server state | One small loader over `openapi-fetch` ([ADR-0014](decisions/0014-client-plain-css-few-libraries.md)) | 0.17 | Two reads (account, transactions). TanStack Query was set aside; a later ADR can adopt it if realtime updates need it |
| Forms | Small hand-written validators ([ADR-0014](decisions/0014-client-plain-css-few-libraries.md)) | — | Email, phone, password and amount. React Hook Form was set aside for forms of two to four fields; the server has the final say |
| Design | **Figma** (fixed) | — | The free plan is enough to design 5 screens. The official remote Figma MCP server works on every plan, but the free Starter plan allows only 20 tool calls a month; paid or Education seats get 200 a day. Community servers (e.g. Framelink) are bound by Figma's REST rate limits too |

### Realtime and video
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| Notifications | **Socket.IO** (fixed) | 4.8 | Authenticate the socket with the same JWT in the handshake (`auth: { token }`, checked in `io.use`). Each user joins a room named after their user id. A transfer emits to the receiver's room. Render keeps WebSockets open; free instances still sleep after 15 idle minutes |
| Video | **Jitsi** (fixed), via **JaaS** (8x8) | no package: Jitsi's own `external_api.js` from `8x8.vc`; `jose` signs the tokens | Decided in [ADR-0024](decisions/0024-help-desk-video-calls-through-jaas.md): a call to the help desk, a new room per call. Jitsi's own docs say meet.jit.si is fine to *test* an integration on, but "not meant for use in production"; it also asks the first participant to sign in and, since October 2026, ends meetings at 95 minutes. JaaS's free developer tier covers **25 monthly active users**, enough for a course demo. Each participant needs a JWT signed with the JaaS private key (RS256), issued by the API. `@jitsi/react-sdk` (1.4.4, last published February 2025) wraps the same script and was not needed |

### AI assistant
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| LLM API | **The `openai` package** (fixed), against any service that speaks its Chat Completions protocol | `openai` 7.65 | Phase 8: Chat Completions, streamed, with the help chat's instructions as the system message ([ADR-0019](decisions/0019-chat-streamed-replies-from-a-replaceable-replier.md)). The service's address, the model and the key are settings (`LLM_API_URL`, `LLM_MODEL`, `LLM_API_KEY`), never code. Choose a current small, cheap model at the service; names change too often to pin here |
| Agent framework | **LangGraph.js** (fixed) + **LangChain.js** | `@langchain/langgraph` 1.7, `@langchain/core` 1.5, `@langchain/anthropic` 1.6 | Both are 1.x (stable since late 2025). Many tutorials still show pre-1.0 APIs such as `createReactAgent`. Today's shortcut is `createAgent` from `langchain`, which runs on LangGraph. Building the graph by hand (`StateGraph`) teaches more |
| Memory | `@langchain/langgraph-checkpoint-mongodb` (`MongoDBSaver`) | 1.5 | Saves the conversation state in your own Mongo, keyed by `thread_id`. This is what the two LangGraph questions on the worksheet are about |
| Observability | **Langfuse** (fixed) | `@langfuse/tracing` + `@langfuse/otel` + `@langfuse/langchain` 6.1 | The current SDK is built on OpenTelemetry. Register `LangfuseSpanProcessor` in a NodeSDK, then pass `CallbackHandler` to the graph. **The plain `langfuse` package is the legacy v3 SDK (3.39)**: don't install it. Langfuse Cloud has a free tier |

### Infrastructure and deployment
| Piece | Choice | Notes |
|-------|--------|-------|
| Docker | **Fixed** (phase 10), [ADR-0025](decisions/0025-three-containers-render-builds-the-api.md) | [`compose.yaml`](../compose.yaml) runs the website (nginx), the API and Mongo as a replica set, for a local run only; the live API is built from the same `server/Dockerfile`. Multi-stage Dockerfiles; `.dockerignore` lets in only what the images are built from. Needs Docker 25 (`start_interval`) and Compose 2.24 (an optional `env_file`), or newer. Developed against Docker 29 |
| Front-end host | **Render** static site (free), [ADR-0017](decisions/0017-deploy-render-resend-page-csp.md) | Static Vite build from `render.yaml`, with a rewrite of all paths to `index.html` (Render serves existing files first), or deep links 404 on refresh. Vercel was the first plan; one Render Blueprint now describes both halves |
| Back-end host | **Render** free web service, `render.yaml` ([deploy steps](deploy.md)) | Sleeps after 15 min idle, ~1 min cold start, no outbound SMTP, files on disk are lost on restart (fine; data lives in Atlas). Built from `server/Dockerfile` on every merge. Vercel can now hold WebSockets (beta), but a long-lived Express + Socket.IO server is a better fit for Render |
| Railway | Listed in the keywords | No longer really free: a one-time $5 trial, then $1/month credit. Fine to *know*, not the default |
| CI | GitHub Actions (or GitLab CI) | On every push: lint, type-check, backend tests. Cypress in CI later |

### Testing
| Piece | Choice | Version | Notes |
|-------|--------|---------|-------|
| Backend tests | **Jest** + **Supertest** (fixed) | 30.5 / 7.3 | Export the Express `app` separately from `app.listen()` so Supertest can call it without a port. **Jest's ESM support is still experimental**, so decided ([ADR-0005](decisions/0005-toolchain-jest-swc-commonjs.md)): a CommonJS server with `@swc/jest`, types checked by `tsc` as a separate step. Plain Node ≥24.9 `require()`s ESM-only dependencies such as `jose` 6, but Jest has its own module loader and does so only under `--experimental-vm-modules`; without it, see gotcha 14 (24.13.1 is installed; pin `>=24.9 <25` in `.nvmrc`, `engines`, Docker and CI). In CommonJS use `__dirname`, not `import.meta.dirname`. The worksheet names Jest, so Vitest is not the plan |
| Test database | `mongodb-memory-server` | 11.3 | A real `mongod` in memory per test run. Use `MongoMemoryReplSet` so transfer transactions work in tests |
| E2E | **Cypress** (fixed) | 16.3 | Cypress 16 removed `Cypress.env()` (use `cy.env()` / `Cypress.expose()`) and `cy.exec()` (use `cy.task()`). On a headless Ubuntu 24.04 machine it needs apt packages (`xvfb xauth libgtk-3-0t64 libgbm-dev libnotify-dev libnss3 libxss1 libasound2t64 libxtst6`). Needs a way to read the OTP in tests: the server's test-mode outbox. For quick ad-hoc UI checks a headless Playwright browser is lighter; Cypress stays the test suite the course asks for |

## Shortlist of gotchas

1. Render free blocks SMTP → send email over an HTTP API (Resend/Brevo), or Nodemailer stays local.
2. Mongo transactions need a replica set → Atlas works; a local Docker Mongo needs `--replSet`.
3. TypeScript 7 breaks `typescript-eslint` and `ts-jest` today → pin TS 6.0.
4. Jest + ESM + TS is fiddly → CommonJS server with ts-jest/swc, or ask about Vitest.
5. meet.jit.si is for testing only → JaaS free tier (25 MAU) for the demo.
6. `vercel.app` and `onrender.com` are different sites → httpOnly cookies become third-party
   cookies (Safari blocks them). Token transport is settled in [ADR-0004](decisions/0004-bearer-jwt-in-sessionstorage-client-logout.md).
7. Twilio trial texts only verified numbers → fine for a demo to yourself, not for classmates.
8. Most online tutorials predate Express 5, React Router 8, MUI 9, LangChain/LangGraph 1.x and
   Langfuse's OpenTelemetry SDK → check the version the tutorial was written for.
9. `create-vite` without `--eslint` scaffolds TS 7 + Oxlint → always pass `--eslint`.
10. `react-router-dom` and `langfuse` are live npm packages from older majors → never install them.
11. Cypress 16 removed `Cypress.env()` and `cy.exec()`, and needs apt packages on a headless Linux machine.
12. `openapi-typescript` peers TS 5 → run it with a pinned `npx`, not as a workspace devDependency.
13. `openapi-typescript` 7 lints with its own older Redocly core and reads `redocly.yaml` → a
    built-in rule can pass `lint:api` and still fail `gen:api` (`operation-4xx-problem-details-rfc7807`
    misreads `allOf`). Run both after changing `redocly.yaml`.
14. `jose` 6 is ESM-only → Jest 30 fails with "Must use import to load ES Module" even on Node
    24.13. Add `jose/` to `transformIgnorePatterns`' exceptions (see 18) and let `@swc/jest`
    transform `.js` too ([ADR-0010](decisions/0010-argon2id-passwords-and-jose-tokens.md)). Plain
    Node and `tsc` (`module: node20`) load it from CommonJS unaided. Checked 2026-11-16.
15. `express-openapi-validator` reports only the first invalid field → pass
    `validateRequests: { allErrors: true }` for one error per field (SU-3). It answers an
    undocumented path 404 and a wrong method 405. Checked 2026-11-16 (5.6.2).
16. `express-openapi-validator` installs response validation *after* request validation, and a body
    parser mounted before it fails before the operation is known → the 400s and 401s it raises
    itself, and malformed-JSON 400s, are never checked against the contract. `server/src/http/contract.ts`
    reorders its middleware (by function name, failing at start-up if they change) so the
    response check starts right after the operation look-up. Checked 2026-11-16 (5.6.2).
17. `@swc/jest` compiles `import * as crypto from 'node:crypto'` to a copy of the module, so
    `jest.spyOn(crypto, 'randomInt')` patches the copy and the code under test still calls the
    real function → in a test, spy on a Node built-in through its default import
    (`import crypto from 'node:crypto'`), which is the module object itself. Checked 2026-11-17.
18. The `mongodb` driver 7.8 loads Node's `os` with a dynamic `import('os')`
    (`lib/runtime_adapters.js`), which Jest's CommonJS sandbox can't run → the handshake goes out
    with empty client metadata and MongoDB 8 refuses it: "Missing required sub-document 'driver'
    in the client metadata document". `transformIgnorePatterns` lets `@swc/jest` compile that one
    file, turning the `import()` into a `require`. The experimental `runtimeAdapters: { os }`
    client option also works but would put a test workaround into the app. Plain Node (the
    server, `test:api`) is unaffected. Checked 2026-11-19 (7.8.0).
19. In `cypress run` with the bundled Electron, headless, the app's CSS and Web Animations stayed
    `running` at time 0, and the same spec passed in Chrome → `test:e2e` runs in Chrome
    (`--browser chrome`), which must be installed. Seen 2026-11-24 (Cypress 16.3, Chrome 154).

20. Render's free web service must bind `0.0.0.0`; a server bound to 127.0.0.1 has no port Render
    can find, and the deploy fails. Its build runs `npm ci` with `NODE_ENV` from the service, so
    `NODE_ENV=production` skips devDependencies (TypeScript): build with `npm ci --include=dev`.
    `npm ci` also runs Cypress's and mongodb-memory-server's binary downloads (about 1 GB):
    `CYPRESS_INSTALL_BINARY=0` and `MONGOMS_DISABLE_POSTINSTALL=1` skip them. Checked 2026-11-25.
    Since P10 this is about the pages' build only: the API's happens in `server/Dockerfile`, which
    sets `NODE_ENV` in its last stage, after the compile.
21. Browsers offer `crypto.randomUUID` only in a secure context (HTTPS or localhost): a page opened
    by a local network address over plain HTTP has none. `crypto.getRandomValues` works anywhere.
22. Vite inlines assets under 4 KB as `data:` URIs, small font subsets included, which a CSP of
    `font-src 'self'` blocks → `build.assetsInlineLimit: 0`. Cypress keeps a page's `<meta>` CSP
    working (38/38 specs passed with one). Checked 2026-11-25 (Vite 8).
23. `@langfuse/langchain`'s handler passes the trace's user and session through the OpenTelemetry
    context, and `LangfuseSpanProcessor` writes them onto each span as it starts. So the tracer
    provider needs `register()` (it installs the async context manager;
    `trace.setGlobalTracerProvider` alone loses them), and a test swaps only the processor's
    `exporter` (an `InMemorySpanExporter`), never the processor. Checked 2026-12-06 (Langfuse 6.2).
24. A LangGraph graph run with `streamMode: 'messages'` sees a model's words through its callbacks,
    not through the values it yields: a test chat model must call
    `runManager.handleLLMNewToken(…, { chunk })` per piece, as real ones do, or no words stream.
    Checked 2026-12-06 (LangGraph 1.7).
25. Langfuse's LangChain handler records a `BaseRetriever` run as a plain span named after the
    retriever's class (the query as input, the documents with their metadata as output), not as
    an observation of type `retriever`. Name the class for what it searches. Checked 2026-12-06
    (Langfuse 6.2).
26. grammY's `bot.start()` (long polling) deletes the bot's webhook first, so polling from a laptop
    silently cuts a deployed bot off; check `getWebhookInfo()` before starting. Checked
    2026-12-06 (grammY 1.48).
27. The MCP SDK's stateless Streamable HTTP mode (`sessionIdGenerator: undefined`) needs a new
    `McpServer` and transport for every request: a server connects to one transport. A POST
    without `Accept: application/json, text/event-stream` is refused 406. Arguments that fail
    the tool's schema come back as a tool result with `isError` ("Input validation error: …"),
    not as a JSON-RPC error, so the client's model can correct itself; the same goes for
    anything a tool throws, message included, so catch what a client must not see. Checked
    2026-12-07 (SDK 1.32).
28. The MCP SDK's client imports `pkce-challenge`, which is ESM-only: Jest needs it in
    `transformIgnorePatterns`' exceptions, like `jose`. Checked 2026-12-07 (SDK 1.32).
29. `@anthropic-ai/sdk` records an OpenTelemetry span of its own for every API call once a tracer
    provider is registered, with GenAI attributes, and `LangfuseSpanProcessor`'s default filter
    exports any span with those. Behind LangChain's Langfuse handler, each model call then shows
    twice: once in its run, and once as a separate trace with no user, doubling token and cost
    totals. Pass `shouldExportSpan: ({ otelSpan }) => isLangfuseSpan(otelSpan)`. Checked
    2026-12-07 (`@anthropic-ai/sdk` 1.17, Langfuse 6.2).

## Sources for these claims

Render SMTP block: <https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports> ·
Render free tier: <https://render.com/docs/free> · Render Blueprints: <https://render.com/docs/blueprint-spec> ·
Render port binding: <https://render.com/docs/web-services> · Resend send email:
<https://resend.com/docs/api-reference/emails/send-email> · Atlas free limits:
<https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/> · Mongoose transactions:
<https://mongoosejs.com/docs/transactions.html> · Jitsi on meet.jit.si vs production:
<https://jitsi.org/api/> · JaaS 25 MAU: <https://developer.8x8.com/jaas/docs/faq/> · Twilio trial:
<https://www.twilio.com/docs/usage/trials> · Vercel WebSockets:
<https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections> ·
Jest ESM: <https://jestjs.io/docs/ecmascript-modules> · Langfuse + LangChain:
<https://langfuse.com/integrations/frameworks/langchain> · LangGraph persistence:
<https://docs.langchain.com/oss/javascript/langgraph/persistence> · React Router v8:
<https://remix.run/blog/react-router-v8> · TS peer ranges: `npm view ts-jest peerDependencies`,
`npm view typescript-eslint peerDependencies`.
