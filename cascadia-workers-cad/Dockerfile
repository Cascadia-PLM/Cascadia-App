# Stage 1: Build conda environment with pythonocc-core
# Base digests pinned (resolved 2026-08-27) so the fragile conda solve builds
# from a known image; bump via `docker buildx imagetools inspect <image>`.
FROM docker.io/condaforge/miniforge3:latest@sha256:006e761a6dcdb6e19e885c54616cad054c960a1191ce92fdf6fbbb9b34e9a279 AS build

# Build context is the repo root (not this directory): the image also carries
# the shared cascadia-workers-commons package alongside the worker source
# (JOBS-8).
COPY cascadia-workers-cad/environment.yml /tmp/environment.yml

RUN conda env create -f /tmp/environment.yml && \
    conda install -y -n base conda-pack && \
    conda-pack -n cad-converter -o /tmp/env.tar && \
    mkdir /venv && \
    cd /venv && \
    tar xf /tmp/env.tar && \
    /venv/bin/conda-unpack

# Collect the licence texts conda packages ship in their own metadata, so the
# image carries each component's terms as its authors published them. This is
# what LGPL asks for when it says a copy of the licence must accompany the
# work, and it covers the whole resolved environment rather than the handful
# of components THIRD-PARTY-NOTICES names by hand.
#
# Best effort by design: `|| true` because the package cache can legitimately
# be absent or pruned, and an image that fails to build over a missing licence
# cache would be a worse outcome than one that ships THIRD-PARTY-NOTICES with
# its canonical URLs and no local copies.
RUN mkdir -p /licenses && \
    (cd /opt/conda/pkgs && \
     find . -path '*/info/licenses/*' -type f -exec cp --parents {} /licenses/ \;) || true

# Stage 2: Slim runtime image
FROM docker.io/library/debian:bookworm-slim@sha256:734a72b3d6142a71993b4bc580ca01d8ca687f77a2c422d96a961d3376b179bc AS runtime

# Install runtime dependencies for OpenCASCADE + Xvfb for offscreen rendering
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
        libx11-6 \
        libxext6 \
        libxrender1 \
        xauth \
        xvfb \
    && rm -rf /var/lib/apt/lists/*

# Copy packed conda environment
COPY --from=build /venv /venv

# Set up environment
ENV PATH="/venv/bin:$PATH"
ENV PYTHONPATH="/app/src:/app/common/src"
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1

# Create non-root user and Xvfb socket directory
# Every worker that writes to the shared vault runs as uid 999. A worker
# creates directories there that the next one writes into (a session's staging
# folder is created by whichever stage runs first), so the uid is pinned
# rather than left to whatever `useradd -r` hands out in each base image.
RUN groupadd -r cadworker && useradd -r -u 999 -g cadworker -m cadworker && \
    mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix

# Create app directory and vault mount point
WORKDIR /app
RUN mkdir -p /vault && chown cadworker:cadworker /vault

# Attribution for everything this image redistributes. THIRD-PARTY-NOTICES is
# reviewed by hand and names the copyleft components and their obligations;
# /app/licenses carries the texts collected from the resolved environment.
COPY cascadia-workers-cad/THIRD-PARTY-NOTICES /app/THIRD-PARTY-NOTICES
COPY --from=build /licenses /app/licenses

# Copy application source and entrypoint
COPY cascadia-workers-cad/src/ /app/src/
COPY cascadia-workers-commons/src/ /app/common/src/
COPY cascadia-workers-cad/entrypoint.sh /app/entrypoint.sh
RUN sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh

# Switch to non-root user
USER cadworker

# Health check
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=60s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:${HEALTH_PORT:-3003}/health')"

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["--worker"]
