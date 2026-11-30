# Base digests pinned (resolved 2026-08-27, shared with the other Python
# workers) so the fragile conda solve builds from a known image; bump via
# `docker buildx imagetools inspect <image>`.
FROM condaforge/miniforge3:latest@sha256:f752860f77bd417aa4db35be3d2e906fdb740fb80f40755ed651fff9e8873aad AS build
# Build context is the repo root (not this directory): the image also carries
# the shared cascadia-workers-commons package alongside the worker source
# (JOBS-8).
COPY cascadia-workers-sim/environment.yml /tmp/environment.yml
RUN conda env create -f /tmp/environment.yml && \
    conda install -y -n base conda-pack && \
    conda-pack -n sim-worker -o /tmp/env.tar --ignore-missing-files && \
    mkdir /venv && cd /venv && tar xf /tmp/env.tar && /venv/bin/conda-unpack

# Collect the licence texts conda packages ship in their own metadata, so the
# image carries each component's terms as its authors published them — the
# GPL texts for CalculiX and Gmsh among them. Best effort by design — see the
# generator's Dockerfile for the reasoning.
RUN mkdir -p /licenses && \
    (cd /opt/conda/pkgs && \
     find . -path '*/info/licenses/*' -type f -exec cp --parents {} /licenses/ \;) || true

FROM debian:bookworm-slim@sha256:7c7b2c966bc9ee8cedfeef67e0e279108992c77681fa595db4a9d65c06ccc587 AS runtime
# OCP (VTK) and gmsh (FLTK/OpenGL) link these even though nothing is ever
# drawn; they are the system libraries the conda-packed environment expects
# from the host image.
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        libgl1 libglu1-mesa libegl1 libglib2.0-0 libgomp1 \
        libx11-6 libxext6 libxrender1 libxcb1 libsm6 libice6 \
        libxcursor1 libxft2 libxinerama1 libxfixes3 libfontconfig1 && \
    rm -rf /var/lib/apt/lists/*
COPY --from=build /venv /venv
ENV PATH="/venv/bin:$PATH" PYTHONPATH="/app/src:/app/common/src" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
# Every worker that writes to the shared vault runs as uid 999. A worker
# creates directories there that the next one writes into (a session's staging
# folder is created by whichever stage runs first), so the uid is pinned
# rather than left to whatever `useradd -r` hands out in each base image.
RUN groupadd -r simworker && useradd -r -u 999 -g simworker -m simworker
WORKDIR /app
RUN mkdir -p /vault && chown simworker:simworker /vault
# Attribution for everything this image redistributes. THIRD-PARTY-NOTICES is
# reviewed by hand and names the copyleft components and their obligations;
# /app/licenses carries the texts collected from the resolved environment.
COPY cascadia-workers-sim/THIRD-PARTY-NOTICES /app/THIRD-PARTY-NOTICES
COPY --from=build /licenses /app/licenses

COPY cascadia-workers-sim/src/ /app/src/
COPY cascadia-workers-commons/src/ /app/common/src/
COPY cascadia-workers-sim/entrypoint.sh /app/entrypoint.sh
RUN sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh
# Fail the build, not the first job, if a solver is missing or will not start
# here. Through the worker's own probe, so the check runs the same lookups a
# job will.
RUN python -m sim_worker.main probe
USER simworker
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=60s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:${HEALTH_PORT:-3008}/health')"
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["--worker"]
