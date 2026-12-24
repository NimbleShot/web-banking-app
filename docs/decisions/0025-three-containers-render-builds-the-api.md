---
status: accepted
date: 2026-12-24
---
# 0025. A local run is three containers; the live API is to run from the same Dockerfile

**Context.** The backend must run in Docker (requirements, phase 10). Outside production the server
listens on 127.0.0.1 only and keeps passcodes in an outbox; in production it refuses the outbox
([0012](0012-test-only-passcode-outbox-route.md), [0017](0017-deploy-render-resend-page-csp.md)). A
container has its own 127.0.0.1, so a development server in one answers nobody outside it.
Transfers need a MongoDB replica set ([0013](0013-mongodb-storage-layout-and-atomic-steps.md)).

**Options.** Containers: the API alone · one for the whole app · one each for the website, the API
and MongoDB. Reaching a development API: a setting for the address it listens on · one network
address shared with the website (no server change, but the site stays cut off after the API
restarts) · production mode, which needs a real email key. Live: an image Render builds from the
repository · an image pushed to a registry.

**Decision.** `docker compose up` starts three containers: nginx with the built pages, passing the
API's paths on; the API, with the assistant and the document search inside it; MongoDB as a replica
set of one. The local API runs in development mode with `LISTEN_HOST=0.0.0.0`, a new setting; left
unset, 0017's rule stands. This replaces 0017's "a container must set `NODE_ENV=production`" for the
local run only: the API's image sets it, and `compose.yaml` overrides it. Only the website's port is
published, and to this machine alone. On Render the API is to be built from the same Dockerfile once
the local run has proved itself; until then nothing in `render.yaml` changes. The pages stay a static
site, which never sleeps and which Render can't convert, and the data stays on Atlas, because a free
service has no disk.

**Consequences.** A fresh clone runs with no keys, reading sign-up codes from the outbox. Keys in
`server/.env` switch on the services that need them, but never the live database: `compose.yaml`
always sets `MONGODB_URI`. A host given `LISTEN_HOST` without `NODE_ENV=production` would serve
passcodes to anyone, so the setting belongs in `compose.yaml` only. The signing secrets in
`docker/local.env` are public and protect nothing but a local run.
