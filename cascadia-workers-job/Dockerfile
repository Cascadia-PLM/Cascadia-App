# Cascadia Jobs Server
# Background job processing workers

# =============================================================================
# Stage 1: Workspace manifests
# =============================================================================
# The single copy of the manifest list, discovered rather than written: every
# top-level `cascadia-*/package.json` the build context carries. Two stages
# below install from it. The list used to be transcribed by hand, once per
# stage, and a workspace that was renamed or deleted had to be fixed in every
# copy; the
# deleted `cad-generation` outlived its package that way. Nothing here runs:
# this stage is a file list the other stages read, not a layer either of them
# inherits. See cascadia-app/Dockerfile for the caching note; the two files
# keep this stage instruction-identical so the builds share its layers.
FROM docker.io/library/node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS manifests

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
FROM docker.io/library/node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS deps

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
FROM docker.io/library/node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS builder

WORKDIR /app

# Copy dependencies
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build application (increase heap for large TanStack Start builds)
ENV NODE_OPTIONS="--max-old-space-size=4096"
RUN npm run build

# =============================================================================
# Stage 4: Runtime dependencies
# =============================================================================
# Split out of the production stage below so it can be built, and therefore
# smoke-tested, without the builder stage — the same seam, for the same reason,
# as cascadia-app/Dockerfile. The first `COPY --from=builder` begins stage 5.
FROM docker.io/library/node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS runtime-deps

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
# repository (https://github.com/Cascadia-PLM/cascadia-occt-wasm), pinned by
# version and SHA-256 so a fresh checkout builds without carrying binaries in
# the tree. Bump the version and every digest together with the OCCT upgrade.
#
# The licence texts come from the same release and are pinned the same way:
# the .wasm is LGPL-2.1 code, and a copy of the licence has to travel with it.
# THIRD-PARTY-NOTICES names where they land.
ARG OCCT_WASM_VERSION=v8.0.2-wasm.2-cascadia.3
ARG OCCT_WASM_BASE_URL=https://github.com/Cascadia-PLM/cascadia-occt-wasm/releases/download
ARG OCCT_CONVERT_JS_SHA256=d294e5dece37a0d2601f9cbf1179494475d2596e4fb3ef88c736ef1b2d7e42d1
ARG OCCT_CONVERT_WASM_SHA256=bc6b68cf8688cf21a7c83b4781b2e094efb69154e0665e0206cbadb95975d9e9
ARG OCCT_LICENSE_LGPL_SHA256=e237fa56668030e928551ddd60f05df5fe957f75eab874bbd017e085ed722e7c
ARG OCCT_LGPL_EXCEPTION_SHA256=04580a884ea6cea294402649ff7b5cbb167d47462d1340a4ed33e550db10a81b
ARG OCCT_RAPIDJSON_LICENSE_SHA256=a140e5d46fe734a1c78f1a3c3ef207871dd75648be71fdda8e309b23ab8b1f32
ARG OCCT_NOTICES_SHA256=1ae970c867316b85cd035718890e26e6a25f8eb53c43546a875018d3888730a1

RUN apk add --no-cache curl && \
    mkdir -p /app/occt /app/licenses/occt && \
    release="${OCCT_WASM_BASE_URL}/${OCCT_WASM_VERSION}" && \
    curl -fsSL -o /app/occt/occt-convert.js "${release}/occt-convert.js" && \
    curl -fsSL -o /app/occt/occt-convert.wasm "${release}/occt-convert.wasm" && \
    for f in OCCT_LICENSE_LGPL_21.txt OCCT_LGPL_EXCEPTION.txt RAPIDJSON_LICENSE.txt THIRD-PARTY-NOTICES.md; do \
      curl -fsSL -o "/app/licenses/occt/${f}" "${release}/${f}"; \
    done && \
    echo "${OCCT_CONVERT_JS_SHA256}  /app/occt/occt-convert.js" | sha256sum -c - && \
    echo "${OCCT_CONVERT_WASM_SHA256}  /app/occt/occt-convert.wasm" | sha256sum -c - && \
    echo "${OCCT_LICENSE_LGPL_SHA256}  /app/licenses/occt/OCCT_LICENSE_LGPL_21.txt" | sha256sum -c - && \
    echo "${OCCT_LGPL_EXCEPTION_SHA256}  /app/licenses/occt/OCCT_LGPL_EXCEPTION.txt" | sha256sum -c - && \
    echo "${OCCT_RAPIDJSON_LICENSE_SHA256}  /app/licenses/occt/RAPIDJSON_LICENSE.txt" | sha256sum -c - && \
    echo "${OCCT_NOTICES_SHA256}  /app/licenses/occt/THIRD-PARTY-NOTICES.md" | sha256sum -c -
COPY --from=builder /app/cascadia-workers-job/occt/occt-convert-child.js ./occt/occt-convert-child.js
COPY --from=builder /app/cascadia-workers-job/occt/package.json ./occt/package.json
ENV OCCT_WASM_DIR=/app/occt

# Attribution for what this image redistributes. Hand-written; it names the
# files fetched above.
COPY --from=builder /app/cascadia-workers-job/THIRD-PARTY-NOTICES ./THIRD-PARTY-NOTICES

# The entrypoint
COPY --from=builder /app/scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Create temp directory for conversions
RUN mkdir -p /app/tmp && \
    chown -R nodejs:nodejs /app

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

# The entrypoint hands off to dumb-init so signals are forwarded.
ENTRYPOINT ["sh", "/app/scripts/docker-entrypoint.sh"]
CMD ["node", ".output/cascadia/server/jobs-worker.mjs"]
