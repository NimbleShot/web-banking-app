# Requirements: Web Banking Application

The authoritative restatement of the course worksheet this app is built from. It says **what**
to build; why each design choice was made is in [`decisions/`](decisions/).

**ID rules:** IDs are append-only, never renumbered or reused. `DB-` means Dashboard, not database.
Each ID gets testable criteria with sub-IDs (`TX-2.a`) before it is built, and test titles start
with the criterion ID.

## 1. The goal in one paragraph

A full-stack web bank. A user signs up with email, password and phone. They prove they own the
email or phone with a 6-digit one-time passcode, then land on a protected dashboard. The dashboard
shows a random starting balance and their recent transactions. They can send money to another
registered user by email. Later phases add a live "you received money" notification, an AI
assistant that answers questions about the user's own account, a video call with the bank's
help desk, Docker, deployment and tests.

Fixed by the worksheet: **React** front end, **Node.js** server, **MongoDB**. UI built from
**Figma** designs. **Twilio** for SMS *or* email validation. Hosted on a platform of your choice.

## 2. Functional requirements (worksheet §1–5)

### Sign up (worksheet §1)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| SU-1 | Sign up with email, password and phone number | Form takes all three; server creates a pending user |
| SU-2 | An email can be registered only once | Second sign-up with the same email gives a clear error. It must hold even if two requests race (see "Open decisions") |
| SU-3 | Email format and phone format are validated | Bad formats are rejected on the client *and* the server, with a message per field |

### Phone / email verification (§2)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| OTP-1 | During sign-up a 6-random-digit passcode is sent by SMS or email | The code arrives; it is random, not sequential or guessable |
| OTP-2 | Correct passcode → registration succeeds → redirect to dashboard | User becomes verified and is logged in |
| OTP-3 | Wrong passcode → error message | User stays unverified; message shown |

### Dashboard (§3)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| DB-1 | Dashboard is protected: reachable only after sign-up or sign-in | Visiting it logged out redirects to login; the API also refuses without a valid token |
| DB-2 | A random balance is set once, at sign-up | Balance appears on first login and doesn't change on refresh |
| DB-3 | User sees balance and recent transactions | List shows counterparty email and signed amount |
| DB-4 | Sign Out button → back to login page | Token or session is gone; Back button doesn't reopen the dashboard |

### Login (§4)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| LG-1 | Sign in with correct email and password | Redirect to dashboard |
| LG-2 | Wrong credentials → error message | Generic message. It doesn't reveal whether the email exists |

### Password reset (added; not in the worksheet)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| PW-1 | A verified user who forgot their password sets a new one with a 6-digit passcode sent to their email | The new password logs in and the old one doesn't. Asking for a code gives the same answer whether or not the email is registered |

### Transaction (§5)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| TX-1 | Send money by typing recipient email and amount, then Submit | Transfer happens; both balances change |
| TX-2 | Insufficient balance → error | Nothing changes for either user |
| TX-3 | Recipient email doesn't exist → error | Nothing changes |
| TX-4 | Sender sees a new record: receiver email and amount with `-` | Appears in sender's list |
| TX-5 | Receiver sees a new record: sender email and amount with `+` | Appears in receiver's list (and, in phase 7, live) |
| TX-6 | The amount is positive and has at most 2 decimal places | Zero, negative, non-numeric or over-precise amounts are rejected; nothing changes |
| TX-7 | A user can't send money to themselves | Rejected with an error; nothing changes |
| TX-8 | A transfer is all-or-nothing, even under concurrent requests | Both balances and the record(s) change together or not at all; two simultaneous transfers can't overdraw |
| TX-9 | A repeated transfer request moves money once (phase 6) | Every transfer carries a one-time key, or is refused. A repeat with the same key, even two sent at once, moves nothing and answers with the first transfer's record and the balance now; the same key with another recipient or amount is refused. The front end sends a new key per transfer |

TX-6..8 are implied by the worksheet rather than written in it. TX-9 was added in phase 6: a
browser can resend a request whose answer was lost.

### Security (implied by the worksheet's keywords; phase 2 on)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| SEC-1 | Passwords are stored only as a slow, salted hash | No plaintext or reversible password anywhere in storage or logs |
| SEC-2 | Sign-up, login, OTP verify and resend, and password reset are rate-limited | Repeated attempts beyond the limit get 429 |
| SEC-3 | CORS allows only the app's own front-end origin; security headers are set | A request from another origin is refused; helmet headers present |
| SEC-4 | Errors don't reveal whether an email is registered (login, resend) | Same response for unknown email and wrong password |
| SEC-5 | Secrets, passwords, OTPs and tokens never appear in logs or responses | Log and response review in tests finds none |
| SEC-6 | A client that hangs up before the answer still counts against the email limit (phase 3) | Requests abandoned mid-way count like answered ones; only the limiter's own 429 is given back |

### Contract (phases 1–2)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| CT-1 | The REST API is defined in Swagger (OpenAPI) before implementation | `api/openapi.yaml` lints clean, opens in Swagger UI and imports into Postman; covers every phase-2 operation, error shapes and the auth scheme |
| CT-2 | Sequence diagrams for the main flows | Mermaid diagrams for sign-up + OTP, login and transfer render on GitHub |
| CT-3 | The phase-1 product decisions are recorded | An accepted ADR for each open decision 1–8 (§4) |
| CT-4 | The server enforces the contract at run time (phase 2) | A request that breaks it gets 400 with an error per field; an unknown path or method gets 404 `NOT_FOUND`; every response in the tests is validated against it |

### MongoDB (phase 3)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| DM-1 | With a database address set, the app keeps its data in MongoDB | The flow from sign-up to transfer works on the database, and a restarted server still knows the users and their transfers |
| DM-2 | The database refuses a second user for one email | Two inserts racing for one email leave one user; the other gets the duplicate-email error |
| DM-3 | A transfer on MongoDB is one transaction | A write that fails midway leaves both balances and the records unchanged; two simultaneous transfers can't overdraw |
| DM-4 | The passcode rules hold on MongoDB under concurrent requests | Wrong tries sent at once all count; resends sent at once store one passcode; a pending sign-up older than 24 hours counts as absent; a reset passcode works once |
| DM-5 | The storage layout is documented in Swagger | The contract's description lists the collections, their keys, fields and indexes, and lints clean |
| DM-6 | Without a database address the server runs on in-memory storage, never in production | Development starts on memory; production without an address is refused, naming the variable; an unreachable database stops start-up with an error that never shows the address's password |

### User interface (phase 5)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| UX-1 | The front end runs on the API in the app's visual design | The client builds and is part of the repo's checks; every screen uses the design's colours, fonts, glass card and background |
| UX-2 | Sign-up and passcode screens | Valid details and the right code reach the dashboard. Each bad field, a taken email and a wrong code show their error. Tries left are shown; at zero the field locks and offers a new code. Israeli mobile numbers only. The password and phone are never written to browser storage |
| UX-3 | Sign-in and sign-out screens | Correct details reach the dashboard; wrong ones show one message that marks both fields. Sign-out removes the token, shows a notice at login, and Back doesn't reopen the dashboard |
| UX-4 | Password reset screens | Any well-formed email gets the same wording. A correct code with a matching new password ends at sign-in with a success notice. A wrong code shows tries left and locks at zero; a retype mismatch costs no try |
| UX-5 | Dashboard screen | Signed-out visitors go to login. The balance and the newest 20 transactions show counterparty, signed amount and date. A new account shows the empty state |
| UX-6 | Send-money screen | A valid transfer returns to the dashboard with the server's balance and record. Amounts become integer agorot without floating point. Each named error shows on its field and moves nothing |
| UX-7 | Failure and session states | An ended session returns to login with a notice; a wrong code or password stays on its screen. Rate limits and server or connection failures show a message. A transfer whose answer was lost asks the user to check their transactions and is never retried automatically |
| UX-8 | A browser test covers the main journey | Against a real server: sign up, read the code, reach the dashboard, send money, sign out |
| UX-9 | Animated screen changes | Between sign-in, sign-up, code and reset screens the card slides and reshapes while the hero fades. The new form takes keyboard focus. With reduced motion, screens switch at once |
| UX-10 | Animated balance after a transfer | The signed amount appears above the balance and both count until it is used up. Every frame adds up to the true balance in agorot and ends on the server's value. With reduced motion, the new balance appears at once |

### Deployment (phase 6)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| DP-1 | In production, passcodes are emailed through an HTTP email API | With the API's mailer the server starts in production and sends each passcode through the API. A missing key or sender address stops start-up, naming the variable. A failed send is logged with its status only |
| DP-2 | Passcode emails are sent after the answer | Sign-up, resend and password-reset requests answer without waiting for the email. A registered and an unknown email get the same answer to a reset request, even when the send fails |
| DP-3 | Outside production the server accepts connections from its own machine only, unless `LISTEN_HOST` says otherwise | A development or test server listens on the loopback address; a production server listens on every interface. `LISTEN_HOST`, an IP address, replaces either ([ADR-0025](decisions/0025-three-containers-render-builds-the-api.md)); anything else stops start-up, naming the variable |
| DP-4 | The API and the front end deploy from the repository | A deploy file describes both services. The server runs from a compiled build. The built front end finds the API by its address, serves deep links, and sends a content security policy |
| DP-5 | The deployed app works end to end | On the deployed app, accounts signed up with emailed codes log in and transfer money, and each side sees the record. The page's security policy blocks nothing the app needs. A forged `X-Forwarded-For` doesn't change the client the rate limits count |

### Realtime (phase 7)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| RT-1 | The live connection signs in with the user's access token | A connection with a valid token is accepted for that token's user only. One with no token, a malformed or expired token, or a token whose user is gone is refused as unauthorized. The server closes an open connection when its token expires |
| RT-2 | A transfer is announced live to its recipient only | After a transfer, every open connection of the recipient receives the transfer as the recipient reads it (the sender's email, a positive amount, the record's id). The sender and other users receive nothing; a refused transfer announces nothing; a repeated request announces the same id |
| RT-3 | The recipient's open dashboard updates without a refresh | The balance and the list update when money arrives, and the incoming amount counts into the balance (at once with reduced motion). A repeated announcement changes nothing. A reconnect reloads the dashboard. A refused or expired connection ends the session with the usual notice |
| RT-4 | A notification icon lists the money received during the visit | On every signed-in screen the header shows how many transfers arrived and haven't been looked at. Pressing it opens a list of them (sender, amount, time) and clears the count. The list lasts for the visit: a reload or sign-out empties it |

### Chatbot (phase 8)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| CB-1 | A signed-in user's chat message gets a streamed reply | The message and the visit's earlier messages get a reply streamed in pieces that ends with a done event. With no model service configured, the reply comes from fixed answers to known questions, and anything else gets a list of the topics covered. No token answers 401. An empty or too long message, too long a history, or a history role other than user and assistant answers 400. An account's 31st message in an hour answers 429 with `Retry-After` |
| CB-2 | With a model service configured, replies come from a language model | The server sends its instructions (general banking and how to use this app, no account data, decline the rest) and the recent conversation to the configured OpenAI-compatible service, and streams the model's words back. A failure before the first word answers 503; after it, the stream ends with an error event. Neither the key nor any message text is logged. The model setting without the service's address, model name or key stops the server at start-up |
| CB-3 | A chat panel on the signed-in screens | On the dashboard and the send-money screen a chat button opens a panel. A sent question shows its reply as it streams. The conversation lasts for the visit: a reload or sign-out empties it. The limit and an unavailable service show a message; an ended session signs out as everywhere else |

### AI banking assistant (phase 9)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| AI-1 | With the assistant configured, the chat answers from the signed-in user's own account | With `CHAT_REPLIER=assistant` the model gets tools for the balance and the recent transactions, and none of them takes a user: each reads the token's user. A question about the balance or recent spending is answered from that user's data, and naming another user or email changes nothing. A run stops after 6 model rounds or 60 seconds. A failure before the first word answers 503; after it, the stream ends with an error event. Neither the key nor message text is logged. The assistant setting without the model name or key stops the server at start-up |
| AI-2 | Asked to send money, the assistant prepares a draft and moves nothing | The stream carries a `transfer-draft` event with the recipient's email and the amount. No transfer is made, no balance changes and no one is looked up. An amount that isn't a positive sum of money is refused to the model. The panel shows a button that opens Send money with both fields filled; the money moves only when the user presses Send there |
| AI-3 | The assistant's conversation is kept per user in MongoDB | With the assistant, each user has one conversation, stored after every step and keyed by the token's user only. The next message continues it, also after a server restart. `GET /api/v1/chat` returns its messages (the user's and the assistant's words) and `DELETE` starts over; neither takes an id. With the fixed answers or the model service, GET answers an empty list and DELETE changes nothing. The panel shows the stored conversation after a reload, and Start over empties it |
| AI-4 | Each assistant run is traced in Langfuse when configured | With both Langfuse keys set, each run is sent as one trace holding its model rounds and tool calls, tagged with the user's id, conversation text included. Without them no tracer is built and nothing is sent; tests and CI never send. With the assistant on, one key without the other stops the server at start-up; the other repliers don't read the keys |

### Video call (phase 11)
The worksheet's call between sender and receiver is replaced by a call to the bank's help desk
([ADR-0024](decisions/0024-help-desk-video-calls-through-jaas.md)).

| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| VC-1 | A signed-in user starts a video call to the help desk | `POST /api/v1/calls` makes a new meeting room with an unguessable name and answers 201 with the meeting's domain, app id and room and the caller's meeting token. The token is signed with the bank's JaaS key, admits to that room only, expires after an hour, is not a moderator's, and names only the signed-in user's id and email. No token answers 401. With calls not configured it answers 503. An account's 6th call in an hour answers 429 with `Retry-After`. No meeting token or key is logged. The JaaS settings and the help desk's address are set all together or not at all; anything else, or a key that isn't an RSA private key, stops the server at start-up |
| VC-2 | The help desk hears of each call by email | Each started call sends one email to the help desk's address before the answer, holding the caller's email and a link into the same room with the help desk's own token, a moderator's, valid for an hour. If the email can't be sent, the call answers 503, so no caller waits for a help desk that was never told |
| VC-3 | A call screen in the web app | The signed-in header offers "Call the help desk" on every signed-in screen. It opens the call screen, which starts one call and shows the meeting in the page; leaving the meeting returns to the dashboard. Calls off, the limit and a failed email show a message on the screen; an ended session signs out as everywhere else. The page's security policy lets scripts and frames come from `https://8x8.vc` and adds no other source |

### Public documents and search (phase 14, beyond the worksheet)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| RAG-1 | The bank publishes its documents | About 20 public documents (terms, privacy, fees, transfers and more) live in `documents/` as Markdown, each with a title, a unique slug, a date, sections and a notice that the bank is fictional. They are drafted from one fact sheet, `documents/facts.md`, that holds the app's real rules and the bank's fixed made-up facts, and no document contradicts it |
| RAG-2 | The documents are searched by meaning | An offline script cuts the documents into one passage per section, embeds each passage and writes an index that records the embedding model and its dimensions. Search embeds the question and returns the closest passages above a minimum score, each with its document, section and score. On a set of known questions the expected document is among the first three results at least 9 times in 10, checked in CI from stored question vectors without a network call. Questions the documents don't cover return nothing. With `DOCUMENT_SEARCH=on`, a missing `EMBEDDING_MODEL` or `EMBEDDING_API_KEY`, or an index built with another model, stops the server at start-up |
| RAG-3 | A Telegram bot answers questions from the documents | A message to the bot gets one reply written by the language model from the best passages only, citing their documents with links. With no passage above the minimum score the bot says the documents don't cover it, without calling the model. A webhook request without the right secret header is refused and nothing is processed. A chat may ask 10 questions an hour and the bot gives at most 300 answers a day; past either, or for a question over 500 characters, it says so without calling the model. A model failure gets an apology. Neither the token, the secret nor the question text is logged. Each answer is traced when tracing is configured. A token without its webhook secret, or without the assistant's model settings, stops the server at start-up |
| RAG-4 | An MCP endpoint serves the documents to AI clients | `/mcp` answers the Model Context Protocol over HTTP without a session or sign-in. It offers `search_bank_documents` (passages with document, section, score and link) and `get_bank_document` (a document's full text by slug). An unknown slug or a query over 500 characters gives a tool error. Requests past a per-address limit get 429. The tools are built from the documents alone, so no account data is reachable |
| RAG-5 | The signed-in assistant answers from the documents | With `DOCUMENT_SEARCH=on` and the assistant, the model also gets `search_bank_documents`, which takes only a query and no user, and returns passages with their document, section and a link to the document's page. A query that is empty or over 500 characters, or a search that fails, goes back to the model as a plain refusal without the service's message; a query the documents don't cover returns no passages. Without document search the tool isn't offered. The account tools are unchanged |
| RAG-6 | The web app shows the documents | `/documents` lists every document and `/documents/<slug>` shows one, without sign-in, built from the committed Markdown without raw HTML, each section heading an anchor. An unknown slug shows a not-found message with the list. The sign-in screens and the chat link to them, and a document page link in the assistant's reply opens the page. The Telegram bot's and the MCP endpoint's links point to these pages |
| RAG-7 | A visitor's chat on the site | The sign-in screens and the document pages carry the chat: the assistant with a session, otherwise a visitor chat that answers from the public documents only, with numbered sources linking their pages, without a token and seeing no account. 10 questions an hour per client address, 500 characters a question, sharing the Telegram bot's daily answer cap; with document search off it answers 503. The header links the documents beside the bank's name, and back to the dashboard with a session or to sign-in without one |

### Docker (phase 10)
| ID | Requirement | Acceptance check |
|----|-------------|------------------|
| DK-1 | The whole bank starts with one command | With Docker and a fresh clone, `docker compose up` starts the website, the API and MongoDB with no keys and no other set-up. At `http://localhost:8080` a user signs up with a code read from the outbox, transfers money, and the receiver sees it live |
| DK-2 | The local data lasts, and the API's image holds only what runs | Accounts and transfers survive `docker compose down` and `up`. The API's image runs as a non-root user and holds no build tools, settings file or secret |
| DK-3 | The live API runs from the same Dockerfile | Render builds the API's image from the repository. Signing in and a transfer work on the live site, and a forged `X-Forwarded-For` doesn't change the client the rate limits count |

### Reserved prefixes (minted when their phase is specified)
`DM` Mongo (phase 3) · `DP` deployment (6) · `UX` Figma and theme (4, 5) · `RT` realtime (7) ·
`CB` chatbot (8) · `AI` assistant (9) · `DK` Docker (10) · `VC` video call (11) · `QA` tests
(12, 13) · `RAG` public documents and search (14, beyond the worksheet, built after 9). The table
below is the worksheet's description they start from.

### Later-phase features
| Phase | Feature | What "done" looks like |
|-------|---------|------------------------|
| 7 | Transfer notification (WebSocket / Socket.IO) | Receiver's open dashboard shows the incoming transfer without a refresh |
| 8 | Customer-service chatbot (OpenAI package) | A chat widget answers general banking questions with an LLM |
| 9 | AI Banking Assistant (LangGraph + LangChain + OpenAI + JWT + MongoDB + Langfuse) | Explains the user's balance and recent transactions, guides them through a transfer, and answers banking questions, all from **that user's** data only. Conversation memory persists. Runs are traced in Langfuse |
| 10 | Backend in Docker | `docker compose up` runs the API (and a local Mongo) |
| 11 | Video call (Jitsi) with the bank's help desk (the worksheet asks for sender and receiver; ADR-0024 replaces it) | A signed-in user starts a call; the help desk gets an email with a link and joins |
| 12 | Backend tests (Jest + Supertest) | Auth, OTP and transfer endpoints covered, including the error cases above |
| 13 | Front-end tests (Cypress) | E2E: sign up → verify → dashboard → transfer → sign out |

## 3. Phases (from the worksheet)

| # | Days | Prerequisites (study) | Deliverable |
|---|------|-----------------------|-------------|
| 1 | 2 | HTTP, REST + CRUD, Postman, Swagger, JWT theory | REST API defined in Swagger (OpenAPI); sequence diagrams |
| 2 | 2 | JS, TypeScript, Node.js, Express, JWT | Backend with **in-memory** storage (no DB); tested with Postman |
| 3 | 1 | MongoDB, Mongoose | DB schema (documented in Swagger); swap memory for Mongo |
| 4 | 0.5 | Figma (basic understanding) | Designs for 5 pages: Registration, Login, Logout, Money Transfer, Dashboard |
| 5 | 2 | HTML, CSS, JS, TypeScript, React, Material UI | Front end |
| 6 | (none given) | Render / Vercel | Deploy BE and FE |
| 7 | 2 | WebSocket, Socket.IO | Transfer notification between customers |
| 8 | 1 | OpenAI package | Customer-service chatbot using an LLM |
| 9 | 3 | LangGraph, LangChain, OpenAI API, Node.js API, JWT, MongoDB, Langfuse | AI Banking Assistant |
| 10 | 1 | Docker | Backend runs in Docker |
| 11 | 2 | Jitsi | Video call sender ↔ receiver |
| 12 | 1 | Jest + Supertest | Backend tests |
| 13 | 1 | Cypress | Front-end tests |

About **18.5 working days** plus deployment. The colours in the worksheet group the phases:
backend 1–3, front end 4–5, deploy 6, realtime and AI 7–9, infrastructure and video 10–11,
testing 12–13.

## 4. Open decisions

The design choices the worksheet leaves open, and where each is settled.

| # | Decision | Settled in |
|---|----------|------------|
| 1 | Verify by SMS or by email? (Email is free and testable; a Twilio trial texts only verified numbers) | [ADR-0001](decisions/0001-otp-by-email-and-passcode-rules.md) |
| 2 | When does the user record exist: unverified user, or separate pending sign-up? What happens to sign-ups never verified? | [ADR-0002](decisions/0002-pending-users-and-unique-email.md), superseded in part by [ADR-0007](decisions/0007-sign-up-sets-credentials-at-verification.md) |
| 3 | What stops a duplicate email: a pre-check, a unique index, or both? What happens when two sign-ups race? | [ADR-0002](decisions/0002-pending-users-and-unique-email.md), superseded in part by [ADR-0007](decisions/0007-sign-up-sets-credentials-at-verification.md) |
| 4 | How is money represented (float, integer minor units, Decimal128)? What range is the random balance? | [ADR-0003](decisions/0003-money-in-agorot-one-record-per-transfer.md) |
| 5 | Transfer records: one per transfer read by both sides, or one per side? How is it made all-or-nothing? | [ADR-0003](decisions/0003-money-in-agorot-one-record-per-transfer.md) |
| 6 | Where does the browser keep the login: a header token in memory/localStorage, or an httpOnly cookie (cross-site between `vercel.app` and `onrender.com`)? | [ADR-0004](decisions/0004-bearer-jwt-in-sessionstorage-client-logout.md), its 401 handling narrowed by [ADR-0015](decisions/0015-only-an-ended-session-signs-out.md) |
| 7 | What does logout mean on the server, given a JWT stays valid until it expires? | [ADR-0004](decisions/0004-bearer-jwt-in-sessionstorage-client-logout.md) |
| 8 | Passcode rules: validity, wrong-try limit, resend rate | [ADR-0001](decisions/0001-otp-by-email-and-passcode-rules.md) |
| 9 | Who starts the video call, and how does the other side find out? | [ADR-0024](decisions/0024-help-desk-video-calls-through-jaas.md): the user calls the bank's help desk, which gets an email with a link |
| 10 | What may the banking assistant do: read-only, or start a transfer behind a human confirmation? | [ADR-0020](decisions/0020-banking-assistant-tools-memory-traces.md): it reads, and pre-fills the send-money form |
