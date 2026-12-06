---
status: accepted
date: 2026-12-05
---
# 0020. Banking assistant: a tool loop on the user's own data, stored conversations, traces

**Context.** [0019](0019-chat-streamed-replies-from-a-replaceable-replier.md)'s chat sees no account
data and keeps no conversation. The assistant explains the user's balance and transactions, guides
a transfer, remembers the conversation and is traced. It combines private data, untrusted input and
a path toward moving money. Open decision 10 asks how far it may act.

**Options.** Power: read only · read and pre-fill a transfer · transfer after a confirmation.
Model access: the OpenAI-compatible service · the provider's own API. Loop: a prebuilt loop · an
explicit graph. Memory: resent by the page · stored per user. Traces: none · a hosted service with
the text · with the text masked · self-hosted.

**Decision.** `CHAT_REPLIER=assistant` adds a third replier; the other two are unchanged. The
model is reached through its provider's own API with LangChain's provider package (`LLM_MODEL`,
`LLM_API_KEY`). A LangGraph graph runs a model node and a tools node until the model stops asking
for tools, at most 6 model rounds or 60 s.
Three tools read the balance, list recent transactions and prepare a transfer draft. None takes a
user: each is bound to the token's user when the request starts. The draft is sent to the page as a
`transfer-draft` event and fills the send-money form; money moves only when the user sends that form.
The MongoDB checkpointer stores each user's conversation under the token's user;
`GET /api/v1/chat` returns it and `DELETE` starts over. With both `LANGFUSE_*` keys set, each run is
traced in Langfuse Cloud (EU), conversation text included. That is the one place message text
leaves the server.

**Consequences.** A tricked model can at worst fill in a form. Changing the assistant's provider is
a code change. Conversation text and account figures reach Langfuse. A conversation grows until
the user starts over, so the history sent to the model is capped.
