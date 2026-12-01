---
status: accepted
date: 2026-12-01
---
# 0019. Chat: a streamed answer from a replaceable replier, signed in, limited per account

**Context.** A chat answers banking and how-to questions with a language model, which costs money
per message, answers differently every time, and must never be called from tests or CI. The API is
stateless. A later phase replaces the replier with an assistant that reads the user's own data.

**Options.** Replier: one model client · an interface with a fixed-answer table and a model client
behind it. Provider: named in code · an OpenAI-compatible service chosen by settings. Delivery:
the whole reply · streamed. Memory: kept by the server · resent by the page. Who: anyone · signed-in
users, limited per account or per address.

**Decision.** `POST /api/v1/chat` takes the message and the visit's earlier messages (roles `user`
and `assistant` only, so the page can't add instructions) and answers `text/event-stream`: `delta`
events with text, then `done`, or `error` if the service fails after the first word. A failure
before it answers `503 CHAT_UNAVAILABLE`. The reply comes from a `Replier`. `CHAT_REPLIER=canned`
(the default) answers from a fixed table; `llm` uses the `openai` package against `LLM_API_URL`,
`LLM_MODEL` and `LLM_API_KEY`, all required then. It requires a token, and each account gets 30
messages an hour in process memory, a new limit beside [0011](0011-per-client-rate-limits.md)'s,
keyed by the token's user. Neither the key nor message text is logged.

**Consequences.** Tests, CI and local runs never reach a paid service. The conversation is lost on
reload; stored memory comes with the assistant. The contract describes the events but can't check
a stream. Switching provider is a settings change, as long as it speaks the OpenAI protocol.
