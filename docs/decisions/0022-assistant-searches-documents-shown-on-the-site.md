---
status: accepted
date: 2026-12-07
---
# 0022. The assistant searches the documents, and the site shows them

**Context.** [0020](0020-banking-assistant-tools-memory-traces.md)'s assistant has three tools, all
on the user's own account, so it can't say what the bank's terms or fees are.
[0021](0021-public-documents-searched-by-meaning.md)'s documents are searched by the Telegram bot and
MCP clients and linked on GitHub, outside the bank's own site.

**Decision.** This amends 0020 and 0021. With `DOCUMENT_SEARCH=on` the assistant gets a fourth tool,
`search_bank_documents`, the same search as the other doors. It takes only the query the model
writes, never a user, and returns passages with their document, section and a link. The assistant
names the document it answers from and links to it. The web app shows every document at
`/documents/<slug>`, public and without sign-in, rendered from the committed Markdown by the app's
own code, never as raw HTML; each section heading is an anchor. Every door's links point there.

**Consequences.** A signed-in customer's search words reach the embedding service, so the privacy
policy says so. The documents ship inside the web app's bundle, loaded only on their pages. A link
to a section depends on its heading's words: renaming a heading breaks old links to it.
