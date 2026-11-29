# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

# Build context is the repo root (not this directory): the image also carries
# the shared cascadia-workers-commons package alongside the worker source.
#
#   docker build -f cascadia-workers-kicad/Dockerfile -t delab-kicad-worker .
#
# Base: the official KiCad 9.0 image, `-full` variant. The plain `9.0` tag has
# kicad-cli, the pcbnew Python module and the symbol/footprint libraries but
# NOT the 3D model library, and a board STEP without component models is a
# bare rectangle. Digest pinned (resolved 2026-11-28, KiCad 9.0.9); bump via
# `docker buildx imagetools inspect kicad/kicad:9.0-full`.
FROM kicad/kicad:9.0-full@sha256:f7d67c2bfff3733b84d5ef9b47eff152a69c1cd7ac1f8060bcc1d98a857a8913

USER root

# pip for the worker's own dependencies. They go into the system interpreter
# on purpose: it is the only one that can `import pcbnew`.
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3-pip && \
    rm -rf /var/lib/apt/lists/*
COPY cascadia-workers-kicad/requirements.txt /tmp/requirements.txt
RUN pip3 install --no-cache-dir --break-system-packages -r /tmp/requirements.txt

# A Java runtime for Freerouting. Freerouting 2.5 is compiled for Java 25,
# which Debian bookworm does not package, so the Temurin JRE is unpacked
# beside it. Both downloads are checksum-pinned.
ADD --checksum=sha256:2edef9e4f81ec5ee426d023336d4cfbd7b4644e99884e7a73a6a867b70b17acf \
    https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_linux_hotspot_25.0.5.1_2.tar.gz \
    /tmp/jre.tar.gz
RUN mkdir -p /opt/jre && \
    tar xzf /tmp/jre.tar.gz -C /opt/jre --strip-components=1 && \
    rm /tmp/jre.tar.gz && \
    /opt/jre/bin/java -version

# Freerouting (GPL-3.0) is a separate program: the worker runs it as a child
# process over a Specctra DSN file and reads back a SES file. See
# THIRD-PARTY-NOTICES.
ADD --checksum=sha256:f6f51bb02245e8e717f9359bd260cc9c5c0b1bc0acc8b7cb2cd5b8ffeb5de3c7 \
    https://github.com/freerouting/freerouting/releases/download/v2.5.0/freerouting-2.5.0.jar \
    /opt/freerouting/freerouting.jar
RUN chmod 644 /opt/freerouting/freerouting.jar

ENV PYTHONPATH="/app/src:/app/common/src" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    KICAD9_SYMBOL_DIR=/usr/share/kicad/symbols \
    KICAD9_FOOTPRINT_DIR=/usr/share/kicad/footprints \
    KICAD9_3DMODEL_DIR=/usr/share/kicad/3dmodels \
    JAVA_BIN=/opt/jre/bin/java \
    FREEROUTING_JAR=/opt/freerouting/freerouting.jar \
    LIBRARY_INDEX_PATH=/app/index/library.sqlite

WORKDIR /app
# Every worker that writes to the shared vault runs as uid 999. A worker
# creates directories there that the next one writes into (a session's staging
# folder is created by whichever stage runs first), so the uid is pinned
# rather than left to whatever `useradd -r` hands out in each base image.
# Here that means renumbering the base image's own user (1000), keeping its
# home and the KiCad configuration in it.
RUN usermod -u 999 kicad && chown -R kicad /home/kicad
RUN mkdir -p /vault /app/index && chown kicad:kicad /vault /app/index

# The library index: one sqlite file built from the image's own symbol and
# footprint libraries, so a search answers in milliseconds and a job never
# parses a 20 MB .kicad_sym. Only the two modules the indexer needs are copied
# first, so editing the rest of the worker does not rebuild it.
COPY cascadia-workers-kicad/src/kicad_worker/__init__.py \
     cascadia-workers-kicad/src/kicad_worker/sexpr.py \
     cascadia-workers-kicad/src/kicad_worker/library_index.py \
     /app/index-src/kicad_worker/
RUN PYTHONPATH=/app/index-src python3 -m kicad_worker.library_index build "$LIBRARY_INDEX_PATH" && \
    chown kicad:kicad "$LIBRARY_INDEX_PATH" && rm -rf /app/index-src

COPY cascadia-workers-kicad/THIRD-PARTY-NOTICES /app/THIRD-PARTY-NOTICES
COPY cascadia-workers-kicad/src/ /app/src/
COPY cascadia-workers-commons/src/ /app/common/src/
COPY cascadia-workers-kicad/entrypoint.sh /app/entrypoint.sh
RUN sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh

# The base image's own unprivileged user: its home already carries the KiCad
# 9.0 configuration (global symbol and footprint library tables) kicad-cli
# needs to resolve `Device:R`.
USER kicad
# Fail the build, not the first job, if any of the three tools is missing.
RUN python3 -m kicad_worker.main probe
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=60s \
    CMD python3 -c "import urllib.request; urllib.request.urlopen('http://localhost:${HEALTH_PORT:-3006}/health')"
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["--worker"]
