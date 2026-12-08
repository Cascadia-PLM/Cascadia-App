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
# smoke-tested, without the builder stage â€” the same seam, for the same reason,
# as cascadia-app/Dockerfile. The first `COPY --from=builder` begins the
# production stage.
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

# The same manifest list the deps stage installed from â€” see stage 1. This
# install differs only in its flags, never in what it is told the workspaces
# are.
COPY --from=manifests /manifests/ ./

# Production deps only, lifecycle scripts off â€” the same policy as
# cascadia-app/Dockerfile. Nothing in the runtime tree needs a postinstall:
# @node-rs/argon2 is the only native runtime dependency and ships napi
# prebuilds, and `postgres` is pure JS. A dependency that does need one
# (sharp, say) fails at *runtime* with a missing-binary error, not at build
# time â€” if that happens, drop --ignore-scripts from both images, not one.
RUN npm ci --omit=dev --ignore-scripts && \
    npm cache clean --force

# =============================================================================
# Stage 4b: Native DWG converter (test branch)
# =============================================================================
# acadrust is pure Rust, so the converter is a static musl binary. It lives in
# the jobs worker image beside the OCCT assets and is invoked directly for DWG
# inputs.
FROM docker.io/library/rust:1.90-alpine AS dwg-converter

RUN apk add --no-cache musl-dev && \
    rustup target add x86_64-unknown-linux-musl

WORKDIR /src
COPY cascadia-workers-dwg/Cargo.toml cascadia-workers-dwg/Cargo.lock ./
COPY cascadia-workers-dwg/src ./src
COPY cascadia-workers-dwg/vendor ./vendor
RUN cargo build --release --locked --target x86_64-unknown-linux-musl

# =============================================================================
# Stage 5: OCCT WebAssembly converter assets
# =============================================================================
# The STEP/IGES -> GLB converter the conversion handler loads at runtime, and
# the licence texts that have to travel with it: the .wasm is LGPL-2.1 code,
# so a copy of its licence ships in the image (see THIRD-PARTY-NOTICES).
#
# Version, release URL and every SHA-256 live in the pin file, which
# `npm run occt:fetch` reads as well: a source checkout and this image resolve
# the same release, and a version bump cannot update one without the other.
# The pin file is copied in beside the assets so the running worker can say
# which release it converts with.
#
# A stage of its own, for three reasons. curl stays out of the production
# image. The download is cached on the pin file alone, so an application
# change does not fetch it again. And it builds by itself, in seconds, which
# is how CI's Docker Build Smoke job proves on every run that the pinned URLs
# and digests still resolve â€” without building the application.
FROM docker.io/library/node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS occt-assets

WORKDIR /occt-assets

COPY cascadia-workers-job/occt/converter-release.env ./occt/converter-release.env

RUN apk add --no-cache curl && \
    set -a && . ./occt/converter-release.env && set +a && \
    release="${OCCT_WASM_BASE_URL}/${OCCT_WASM_VERSION}" && \
    mkdir -p licenses && \
    curl -fsSL -o occt/occt-convert.js "${release}/occt-convert.js" && \
    curl -fsSL -o occt/occt-convert.wasm "${release}/occt-convert.wasm" && \
    for f in OCCT_LICENSE_LGPL_21.txt OCCT_LGPL_EXCEPTION.txt RAPIDJSON_LICENSE.txt THIRD-PARTY-NOTICES.md; do \
      curl -fsSL -o "licenses/${f}" "${release}/${f}"; \
    done && \
    echo "${OCCT_CONVERT_JS_SHA256}  occt/occt-convert.js" | sha256sum -c - && \
    echo "${OCCT_CONVERT_WASM_SHA256}  occt/occt-convert.wasm" | sha256sum -c - && \
    echo "${OCCT_LICENSE_LGPL_SHA256}  licenses/OCCT_LICENSE_LGPL_21.txt" | sha256sum -c - && \
    echo "${OCCT_LGPL_EXCEPTION_SHA256}  licenses/OCCT_LGPL_EXCEPTION.txt" | sha256sum -c - && \
    echo "${OCCT_RAPIDJSON_LICENSE_SHA256}  licenses/RAPIDJSON_LICENSE.txt" | sha256sum -c - && \
    echo "${OCCT_NOTICES_SHA256}  licenses/THIRD-PARTY-NOTICES.md" | sha256sum -c -

# =============================================================================
# Stage 6: Production
# =============================================================================
FROM runtime-deps AS production

# Copy built application
COPY --from=builder /app/.output ./.output

# Copy job-related code
COPY --from=builder /app/cascadia-api/src/db ./cascadia-api/src/db

# OCCT WebAssembly CAD converter. The fetched assets and their pin file come
# from the stage above; the child-process entry point and the package.json
# that scopes the directory to CommonJS are this repository's own files. They
# sit together because the Emscripten factory locates its `.wasm` relative to
# its own JS file, and esbuild cannot bundle either of them.
COPY --from=occt-assets /occt-assets/occt/ ./occt/
COPY --from=occt-assets /occt-assets/licenses/ ./licenses/occt/
COPY --from=builder /app/cascadia-workers-job/occt/occt-convert-child.js ./occt/occt-convert-child.js
COPY --from=builder /app/cascadia-workers-job/occt/package.json ./occt/package.json
ENV OCCT_WASM_DIR=/app/occt

# Native DWG converter binary (test branch).
COPY --from=dwg-converter /src/target/x86_64-unknown-linux-musl/release/cascadia-dwg-converter /app/dwg-converter
ENV DWG_CONVERTER_PATH=/app/dwg-converter

# Attribution for what this image redistributes. Hand-written; it names the
# files fetched above.
COPY --from=builder /app/cascadia-workers-job/THIRD-PARTY-NOTICES ./THIRD-PARTY-NOTICES

# The entrypoint
COPY --from=builder /app/scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# The temp directory for conversions, and the vault's mount point. The vault
# is created here, owned by the user the worker runs as, because an empty
# volume takes the ownership of the directory it is first mounted over: a
# shared vault volume this image reached before the app's would otherwise be
# root's, and neither container could write to it.
RUN mkdir -p /app/tmp /app/vault && \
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
