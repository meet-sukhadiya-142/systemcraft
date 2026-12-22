# syntax=docker/dockerfile:1
# PLT-06 · One image for every environment (Platform §2.6, REPO §10). Build from the repository root:
#   docker build -f infra/Dockerfile -t systemcraft:<tag> .
# Behind a TLS-inspecting proxy, pass its CA for the build only (it never ends up in the image):
#   docker build --secret id=extra_ca,src=/path/to/proxy-ca.pem -f infra/Dockerfile -t systemcraft:<tag> .

# Node 26 (matches .nvmrc), pinned by digest; refresh both lines together.
ARG NODE_IMAGE=node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

# --- deps: the pinned pnpm and every package in the lockfile -----------------------------------------
FROM ${NODE_IMAGE} AS deps
ENV CI=true TURBO_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
 && npm install --global --no-audit --no-fund --loglevel=error \
      "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")" \
 && pnpm fetch

# --- build: web app and server bundles ---------------------------------------------------------------
FROM deps AS build
COPY . .
RUN pnpm install --offline --frozen-lockfile && pnpm build

# --- prod-deps: the server's production dependencies only --------------------------------------------
FROM build AS prod-deps
RUN find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --offline --frozen-lockfile --prod --filter @systemcraft/server

# --- runtime ------------------------------------------------------------------------------------------
# The monorepo layout is kept (/app/backend, /app/frontend/dist, /app/database/migrations), so the
# server finds the web app and the migrations at the same relative paths as in development.
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app/backend
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/backend/node_modules /app/backend/node_modules
COPY --from=build /app/backend/package.json /app/backend/bundles.manifest.json ./
COPY --from=build /app/backend/dist ./dist
COPY --from=build /app/frontend/dist /app/frontend/dist
COPY --from=build /app/database/migrations /app/database/migrations
# Files stay owned by root, so the app cannot modify its own code.
USER node
EXPOSE 3000
# Liveness only; Compose overrides it with /readyz so traffic waits for the database and migrations.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Last, so a new commit does not invalidate the layers above.
ARG BUILD_SHA=dev
ARG BUILD_TIME=
ENV BUILD_SHA=${BUILD_SHA} BUILD_TIME=${BUILD_TIME}
LABEL org.opencontainers.image.source="https://github.com/meet-sukhadiya-142/systemcraft" \
      org.opencontainers.image.revision="${BUILD_SHA}"
CMD ["node", "dist/main.js"]
