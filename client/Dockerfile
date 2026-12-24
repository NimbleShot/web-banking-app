# The website's image for a local run (docs/decisions/0025): the built pages behind nginx, which
# passes the API's paths on to the API's container. The live site doesn't use it (render.yaml). It is
# built from the repository's root, where the lockfile is: docker build -f client/Dockerfile .

FROM node:24-slim AS build
WORKDIR /app
# The manifests first: while they don't change, Docker reuses the installed packages.
COPY .npmrc package.json package-lock.json ./
COPY api/package.json api/
COPY client/package.json client/
COPY server/package.json server/
ENV CYPRESS_INSTALL_BINARY=0 MONGOMS_DISABLE_POSTINSTALL=1
RUN npm ci
COPY tsconfig.base.json ./
COPY api api
COPY documents documents
COPY client client
# Without VITE_API_URL the pages call their own address, where nginx answers.
RUN npm run build -w client

FROM nginx:1.30-alpine
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
