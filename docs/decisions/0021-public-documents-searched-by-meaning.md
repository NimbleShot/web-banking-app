---
status: accepted
date: 2026-12-06
---
# 0021. Public documents searched by meaning, through a Telegram bot and an MCP endpoint

**Context.** The bank publishes documents (terms, privacy, fees, transfers…) that anyone may read
and ask about, without an account: from Telegram, or from an AI assistant they already use.
[0019](0019-chat-streamed-replies-from-a-replaceable-replier.md)'s chat answers only signed-in
users, limited per account, because each answer costs money; these doors have no account to limit.

**Options.** Search: by words · by meaning (embeddings) · both. Index: a database vector index
(Atlas Vector Search) · vectors in a file the server loads. Embeddings: Voyage · any
OpenAI-compatible service · a model inside the server. Answer: return passages · a model writes an
answer from them.

**Decision.** The documents are Markdown files in `documents/`, drafted once from
`documents/facts.md` and committed. An offline script cuts them into one passage per section,
embeds each with an OpenAI-compatible service (`DOCUMENT_SEARCH=on`, `EMBEDDING_API_URL`,
`EMBEDDING_MODEL`, `EMBEDDING_API_KEY`) and commits the vectors with the model's name. The server
loads them at start-up and ranks passages by cosine similarity to the question's embedding,
keeping those above a minimum score. A Telegram bot answers with the assistant's model from the
best passages only, citing them; with none above the score it says so without calling the model.
An MCP endpoint returns passages and documents to the AI that asks, which writes its own answer.
Neither door reaches account data. Telegram is limited per chat and per day, MCP per address. A
question's text goes to the embedding service, the model and, when configured, Langfuse.

**Consequences.** Each question costs one embedding call. A new embedding model means re-embedding
the documents, and a mismatch stops the start. In-memory search suits thousands of passages; past
that, a vector index. Strangers spend model money, within the daily cap. Answers are only as right
as the documents.
