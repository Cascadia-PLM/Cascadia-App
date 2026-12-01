# Cascadia Jobs Server
# Background job processing workers

# =============================================================================
# Stage 1: Workspace manifests
# =============================================================================
# The single copy of the manifest list, discovered rather than written: every
# top-level `cascadia-*/package.json` the build context carries, whichever
# edition this tree composes. Two stages below install from it. The list used
# to be transcribed by hand, once per stage and then once per edition, and a
# workspace that was renamed or deleted had to be fixed in every copy; the
# deleted `cad-generation` outlived its package that way. Nothing here runs:
# this stage is a file list the other stages read, not a layer either of them
# inherits. See cascadia-app/Dockerfile for the caching note; the two files
# keep this stage instruction-identical so the builds share its layers.
FROM docker.io/library/node:22-alpine@sha256:c610fcdfb1d5b4740dd70c284ed3cb16bb857e0f7166196e36a5501df7a3aa32 AS manifests

WORKDIR /src
COPY . .

# Root manifests, then every workspace manifest under its own directory, before
# the install: `npm ci` in a workspace root reads them to know what each
# workspace depends on. Without them it succeeds and quietly installs only the
# root's dependencies. (Every npm workspace is a top-level `cascadia-*`
# directory with a package.json; the Python workers have none and are not npm
# workspaces, so the glob leaves them out.)
RUN mkdir /manifests && cp package.json package-lock.json /manifests/ && \
    for f in cascadia-*/package.json; do \
      mkdir -p "/manifests/${f%/*}" && cp "$f" "/manifests/$f"; \
    done

# =============================================================================
# Stage 2: Dependencies
# =============================================================================
FROM docker.io/library/node:22-alpine@sha256:c610fcdfb1d5b4740dd70c284ed3cb16bb857e0f7166196e36a5501df7a3aa32 AS deps

WORKDIR /app

# Root manifests plus every workspace manifest, from the stage that owns the
# list. Building this stage alone therefore proves the whole list resolves,
# which is what CI's Docker Build Smoke job does on every run.
COPY --from=manifests /manifests/ ./

# Install all dependencies
RUN npm ci

# =============================================================================
# Stage 3: Builder
# =============================================================================
FROM docker.io/library/node:22-alpine@sha256:c610fcdfb1d5b4740dd70c284ed3cb16bb857e0f7166196e36a5501df7a3aa32 AS builder

WORKDIR /app

# Copy dependencies
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build application (increase heap for large TanStack Start builds)
ENV NODE_OPTIONS="--max-old-space-size=4096"
# Which edition's job handlers this worker carries. Empty by default: given no
# name, scripts/build-app.mjs resolves the edition this tree composes, so one
# Dockerfile builds whichever edition the context carries. See
# cascadia-app/Dockerfile. Unquoted on purpose: an empty value must expand to
# no argument at all, not to an empty one.
ARG APP=
RUN npm run build:app -- $APP

# Record which app was built, for the runtime command: an ARG does not cross
# stages (scripts/docker-entrypoint.sh exports it from this file).
RUN echo "${APP:-$(node --input-type=module -e "import { resolveApp } from './scripts/edition.mjs'; console.log(resolveApp())")}" > .edition

# =============================================================================
# Stage 4: Runtime dependencies
# =============================================================================
# Split out of the production stage below so it can be built, and therefore
# smoke-tested, without the builder stage — the same seam, for the same reason,
# as cascadia-app/Dockerfile. The first `COPY --from=builder` begins stage 5.
FROM docker.io/library/node:22-alpine@sha256:c610fcdfb1d5b4740dd70c284ed3cb16bb857e0f7166196e36a5501df7a3aa32 AS runtime-deps

WORKDIR /app

# Install dumb-init and additional tools for conversions
RUN apk add --no-cache \
    dumb-init \
    # For office document conversions (optional, adds ~200MB)
    # libreoffice \
    # For image processing
    imagemagick \
    # For PDF operations
    ghostscript

# The same manifest list the deps stage installed from — see stage 1. This
# install differs only in its flags, never in what it is told the workspaces
# are.
COPY --from=manifests /manifests/ ./

# Production deps only, lifecycle scripts off — the same policy as
# cascadia-app/Dockerfile. Nothing in the runtime tree needs a postinstall:
# @node-rs/argon2 is the only native runtime dependency and ships napi
# prebuilds, and `postgres` is pure JS. A dependency that does need one
# (sharp, say) fails at *runtime* with a missing-binary error, not at build
# time — if that happens, drop --ignore-scripts from both images, not one.
RUN npm ci --omit=dev --ignore-scripts && \
    npm cache clean --force

# =============================================================================
# Stage 5: Production
# =============================================================================
FROM runtime-deps AS production

# Copy built application
COPY --from=builder /app/.output ./.output

# Copy job-related code
COPY --from=builder /app/cascadia-api/src/db ./cascadia-api/src/db

# OCCT WebAssembly CAD converter: the STEP/IGES -> GLB assets the conversion
# handler loads at runtime, plus its child-process entry point. They sit beside
# each other because the Emscripten factory locates its own `.wasm` relative to
# its JS file, and esbuild cannot bundle either of them.
#
# The converter's JS/.wasm artifacts are release assets of the separate build
# repository (https://github.com/nelinnemann/cascadia-occt-wasm), pinned by
# version and SHA-256 so a fresh checkout builds without carrying binaries in
# the tree. Bump the version and both digests together with the OCCT upgrade.
ARG OCCT_WASM_VERSION=v8.0.2-wasm.2
ARG OCCT_WASM_BASE_URL=https://github.com/nelinnemann/cascadia-occt-wasm/releases/download
ARG OCCT_CONVERT_JS_SHA256=dec5afb50f715a37862bae6f22ad1829cb407d0ad48c88b8faf65e77aaf4ebe6
ARG OCCT_CONVERT_WASM_SHA256=b74104192f4bc65025458c172e4ac7445776a67ba81209667ff26c45cad62da3

RUN apk add --no-cache curl && \
    mkdir -p /app/occt && \
    curl -fsSL -o /app/occt/occt-convert.js "${OCCT_WASM_BASE_URL}/${OCCT_WASM_VERSION}/occt-convert.js" && \
    curl -fsSL -o /app/occt/occt-convert.wasm "${OCCT_WASM_BASE_URL}/${OCCT_WASM_VERSION}/occt-convert.wasm" && \
    echo "${OCCT_CONVERT_JS_SHA256}  /app/occt/occt-convert.js" | sha256sum -c - && \
    echo "${OCCT_CONVERT_WASM_SHA256}  /app/occt/occt-convert.wasm" | sha256sum -c -
COPY --from=builder /app/cascadia-workers-job/occt/occt-convert-child.js ./occt/occt-convert-child.js
COPY --from=builder /app/cascadia-workers-job/occt/package.json ./occt/package.json
ENV OCCT_WASM_DIR=/app/occt

# The edition marker and the entrypoint that reads it
COPY --from=builder /app/.edition ./.edition
COPY --from=builder /app/scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Create temp directory for conversions
RUN mkdir -p /app/tmp && \
    chown nodejs:nodejs /app/tmp

# Switch to non-root user
USER nodejs

# Environment defaults
ENV NODE_ENV=production
ENV WORKER_CONCURRENCY=5
ENV JOB_TYPES=*
ENV JOB_TIMEOUT=300000

# Health check (jobs server exposes metrics endpoint)
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
    CMD node -e "require('http').get('http://localhost:3002/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Labels
LABEL org.opencontainers.image.title="Cascadia PLM - Jobs Server"
LABEL org.opencontainers.image.description="Background job workers for Cascadia PLM"

# The entrypoint exports APP from the builder's `.edition` marker unless the
# caller set it, then hands off to dumb-init. Shell form for the command so
# ${APP} expands — the exec form would pass it literally.
ENTRYPOINT ["sh", "/app/scripts/docker-entrypoint.sh"]
CMD node ".output/${APP}/server/jobs-worker.mjs"
