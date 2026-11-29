---
status: accepted
date: 2026-11-29
---
# 0018. Live notifications: a token-signed Socket.IO connection, one room per user

**Context.** A recipient's open dashboard must show an incoming transfer without a refresh. The
API is stateless, with a one-hour bearer token ([0004](0004-bearer-jwt-in-sessionstorage-client-logout.md)),
and a repeated transfer request answers with the first transfer ([0016](0016-transfer-idempotency-key.md)).
OpenAPI has no place for messages a server pushes. A later phase sends a video-call invite the same way.

**Options.** Delivery: Socket.IO on the API's port · server-sent events · polling the list. Who
may listen: the token in the handshake · a client "join" message naming a user. A token that
expires on an open connection: close it · check only at connect. Repeats: announce once (the
store reports new or repeat) · announce again with the same id. Documenting the event: an
extension in the contract · an AsyncAPI file · prose only.

**Decision.** Socket.IO shares the API's port and its `CORS_ORIGIN`. The client sends the access
token in the handshake's `auth`, never in the URL. The server checks it as it checks a request
(valid, and its user exists), puts the connection in the room of the token's user only, and
closes it when the token expires. A refused or closed connection ends the session on the page
as an `UNAUTHORIZED` answer does ([0015](0015-only-an-ended-session-signs-out.md)). After a
transfer the server emits `transferReceived`, the transfer as the recipient reads it, to the
recipient's room. A repeated request emits again with the same id; the page ignores an id it
has shown. The contract describes the event under `x-socket-events`, with the `Transaction` schema.

**Consequences.** An event for a user with no open connection is lost, so the page reloads its
data on every (re)connect. One server instance only; more would need a Socket.IO adapter.
The page's CSP lists the API's `wss://` address beside its `https://` one.
