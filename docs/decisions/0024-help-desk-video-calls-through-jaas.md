---
status: accepted
date: 2026-12-14
---
# 0024. Video calls go to the help desk through JaaS, one room per call, announced by email

**Context.** The worksheet asks for a Jitsi video call between the sender and the receiver of a
transfer. The bank offers a call to its help desk instead: one party outside the app, with no
account. Open decision 9 asked who starts a call and how the other side finds out. Jitsi runs on
the public meet.jit.si, on JaaS (Jitsi as a Service, by 8x8), or on a server of one's own.

**Options.** Who: user and user (the worksheet) · user and help desk. Where: meet.jit.si (no
account, but not meant for production use, the first participant must sign in, and meetings stop
after 95 minutes) · JaaS (free up to 25 monthly active users; each participant holds a token the
app signs) · self-hosted (needs open UDP ports, which the host doesn't offer). Room: one standing
help desk room · a new room per call. Telling the help desk: email · the Telegram bot · a help
desk screen in the app.

**Decision.** A signed-in user starts a call; the other side is a fixed help desk outside the app.
Calls run on JaaS. The API makes a new room per call with a random name and signs two RS256
tokens with the bank's JaaS key, both for that room only and valid for an hour: the caller's (not
a moderator) goes back in the answer; the help desk's (a moderator) goes by email to a configured
address, inside a link to the room. The page embeds the meeting with Jitsi's own script from
`8x8.vc`. Neither token nor the key is ever logged.

**Consequences.** Callers never meet each other: each room is new and its tokens name only it.
The help desk needs no account, only the inbox. A failed email answers 503 rather than leave a
caller waiting. The free plan's 25 monthly participants bound the demo. The page's security
policy admits scripts and frames from `https://8x8.vc`. Calls between users, ringing inside the
app and recording are not built.
