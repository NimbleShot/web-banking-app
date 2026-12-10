---
status: accepted
date: 2026-12-10
---
# 0023. A visitor's chat answers from the public documents

**Context.** [0019](0019-chat-streamed-replies-from-a-replaceable-replier.md)'s chat is for signed-in users
only, limited per account, so the sign-in screen and the document pages
([0022](0022-assistant-searches-documents-shown-on-the-site.md)) have none for a visitor. The
Telegram bot ([0021](0021-public-documents-searched-by-meaning.md)) already answers anyone from
the documents.

**Decision.** This amends 0019 and 0021, and [0015](0015-only-an-ended-session-signs-out.md) on these pages. The sign-in screens and the document pages carry the
site's chat: the assistant while there is a session, otherwise a visitor chat. The visitor chat
calls `POST /api/v1/documents/questions`, which takes no token and ignores one that is sent. It
answers with the Telegram bot's answerer, one shared instance per server, so the two doors share
its 300 answers a day. Each client address may ask 10 questions an hour; the address is counted,
and reaches logs and traces only as a keyed hash: the request's own log line names no address and
keeps only an allowlist of headers. One question at a
time, no history kept anywhere. The contract's rule that only auth operations are open now also
allows `/api/v1/documents/`. The header links the documents beside the bank's name, and the way
back: the dashboard with a session, sign-in without one. A session that ends on these pages
switches the chat to the visitor's with a notice and leaves the reader on the page, where 0015
returns to sign-in.

**Consequences.** Strangers on the web can spend model money, bounded by the per-address limit
and the shared daily cap; an address that changes often gets more, up to the cap. The privacy
documents name the web app as a door to the document assistant.
