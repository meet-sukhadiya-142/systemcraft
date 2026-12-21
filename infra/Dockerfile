# syntax=docker/dockerfile:1
# SystemCraft image (REPO-AND-STANDARDS §10, PLT-06): one image for local Compose, the preview and the Crest VM (T1).
# Build from the repository root:
#   docker build --file infra/Dockerfile --tag systemcraft:local --build-arg BUILD_SHA="$(git rev-parse HEAD)" .
# Every stage uses Node 26.15.1 (.nvmrc, GD-1) slim, pinned by its multi-arch index digest (linux/amd64 and arm64).
# To move to a new patch release, read the digest of the new tag from Docker Hub and update the version and digest.
ARG NODE_IMAGE=node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

# deps: the pinned pnpm (package.json `packageManager`; Corepack is not assumed) and every package in the lockfile,
# fetched into the store. Only the lockfile, the workspace file (it carries the public registry) and the root manifest
# are copied, so this layer is rebuilt only when dependencies change.
FROM ${NODE_IMAGE} AS deps
ENV CI=true \
    pnpm_config_store_dir=/pnpm/store \
    TURBO_TELEMETRY_DISABLED=1 \
    DO_NOT_TRACK=1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")" \
      --registry=https://registry.npmjs.org/ \
 && npm cache clean --force \
 && pnpm fetch

# build: offline install from the store, build the server and the web app, refuse a stale bundle manifest, then
# assemble the runtime tree in /out: the server's dist (with the migrations), its production dependencies, the manifest
# and the web build. `pnpm deploy` resolves the deployed package again, so it reads registry metadata (not --offline).
FROM deps AS build
ARG BUILD_SHA=""
ARG BUILD_TIME=""
COPY . .
RUN pnpm install --offline --frozen-lockfile
RUN BUILD_SHA="${BUILD_SHA}" BUILD_TIME="${BUILD_TIME}" pnpm build
RUN pnpm bundles:manifest --check
RUN pnpm --filter @systemcraft/server deploy --prod /deploy \
 && mkdir -p /out/backend /out/frontend \
 && cp -a /deploy/package.json /deploy/node_modules /out/backend/ \
 && cp -a backend/dist /out/backend/dist \
 && cp backend/bundles.manifest.json /out/backend/ \
 && cp -a frontend/dist /out/frontend/dist

# runtime: no pnpm, no sources, no dev dependencies. Files stay owned by root, so the `node` user cannot modify them.
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app/backend
COPY --from=build /out /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
