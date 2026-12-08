# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC
#
# Native DWG -> GLB converter, built on acadrust.
#
# Build context = the converter package root. That is the split repository root;
# in the Cascadia-App monorepo the equivalent build is
#
#   docker build -f cascadia-workers-dwg/Dockerfile cascadia-workers-dwg
#
# The Rust stage produces a static musl binary, so the runtime image is a plain
# Alpine base and the same binary can be copied into another musl-based image
# (the monorepo jobs worker does that after the split; see
# docs/consumer-integration.md).

# =============================================================================
# Stage 1: build (static musl; the same toolchain as the monorepo worker stage)
# =============================================================================
FROM docker.io/library/rust:1.90-alpine AS build

RUN apk add --no-cache musl-dev && \
    rustup target add x86_64-unknown-linux-musl

WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY vendor ./vendor
RUN cargo build --release --locked --target x86_64-unknown-linux-musl

# =============================================================================
# Stage 2: runtime (non-root, CLI one-shot)
# =============================================================================
FROM docker.io/library/alpine:3.22

# Packaging version: the image/tag version set by the release pipeline
# (DWGCONV_VERSION). The crate's own version, printed by `--version`, comes from
# Cargo.toml and is independent of this label.
ARG DWGCONV_VERSION=dev

LABEL org.opencontainers.image.title="Cascadia native DWG converter"
LABEL org.opencontainers.image.description="DWG/DXF -> GLB converter built on acadrust"
LABEL org.opencontainers.image.version="${DWGCONV_VERSION}"
LABEL org.opencontainers.image.licenses="AGPL-3.0-or-later"
# Update to the split repository URL when the package moves out of Cascadia-App.
LABEL org.opencontainers.image.source="https://github.com/Cascadia-PLM/Cascadia-App"

# Non-root runtime user. uid/gid 1000 matches the usual Linux desktop user, so a
# bind-mounted ./data directory is writable without a chown dance (see README).
RUN addgroup -g 1000 -S dwg && \
    adduser -u 1000 -S -G dwg -h /data dwg

COPY --from=build /src/target/x86_64-unknown-linux-musl/release/cascadia-dwg-converter /usr/local/bin/cascadia-dwg-converter
RUN mkdir -p /data/input /data/output && \
    chown -R dwg:dwg /data

# Licence texts travel with the binary: AGPL for Cascadia's own code, MPL-2.0
# and the upstream notices for the pinned acadrust dependency.
COPY THIRD-PARTY-NOTICES.md /usr/share/licenses/cascadia-dwg-converter/THIRD-PARTY-NOTICES.md
COPY licenses /usr/share/licenses/cascadia-dwg-converter/

# The CLI's conventional input/output mount points; the compose file and README
# bind ./data over /data.
VOLUME ["/data/input", "/data/output"]

USER dwg
WORKDIR /data
ENTRYPOINT ["/usr/local/bin/cascadia-dwg-converter"]
