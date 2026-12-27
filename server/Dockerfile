# The API's image (docs/decisions/0025), for a local run (compose.yaml) and the live service
# (render.yaml). It is built from the repository's root, where the lockfile is:
# docker build -f server/Dockerfile .
#
# Never an ARG for a secret: Render passes the service's variables to the build, and a declared one
# can be read back from the image.

# The manifests alone: while they don't change, Docker reuses the packages installed below.
FROM node:24-slim AS manifests
WORKDIR /app
COPY .npmrc package.json package-lock.json ./
COPY api/package.json api/
COPY client/package.json client/
COPY server/package.json server/

# Every package, to compile the TypeScript.
FROM manifests AS build
ENV CYPRESS_INSTALL_BINARY=0 MONGOMS_DISABLE_POSTINSTALL=1
RUN npm ci
COPY tsconfig.base.json ./
COPY api api
COPY server server
RUN npm run build -w server

# Only the packages the running server needs.
FROM manifests AS packages
RUN npm ci --omit=dev -w server

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=packages /app/node_modules node_modules
# npm installs some of the server's packages here instead (openai, today): without them the server
# doesn't start.
COPY --from=packages /app/server/node_modules server/node_modules
COPY --from=build /app/server/dist server/dist
# Read at start-up: the contract, and the bank's documents with their search index.
COPY api/openapi.yaml api/
COPY documents documents
USER node
EXPOSE 3000
CMD ["node", "--enable-source-maps", "server/dist/server.js"]
