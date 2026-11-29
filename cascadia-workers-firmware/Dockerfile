# Base digest pinned (resolved 2026-11-28) so the toolchain install builds
# from a known image; bump via `docker buildx imagetools inspect <image>`.
FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64
# Build context is the repo root (not this directory): the image also carries
# the shared cascadia-workers-commons package alongside the worker source
# (JOBS-8).

# g++ builds and runs the native unit tests; cppcheck is the static analyser;
# libsimavr is the AVR emulator the harness below links; git lets a job's
# lib_deps name a repository.
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        g++ libc6-dev make cppcheck \
        simavr libsimavr-dev libelf-dev \
        git ca-certificates && \
    rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir \
        "platformio>=6.1.18,<6.2" \
        "pika>=1.3" "psycopg[binary]>=3.1" "pydantic>=2.0" "pydantic-settings>=2.0" \
        "pytest>=7.0"

# The simavr harness: one small C program against simavr's IRQ API.
COPY cascadia-workers-firmware/src/firmware_worker/native/avr_sim.c /tmp/avr_sim.c
RUN gcc -O2 -Wall -Wextra -o /usr/local/bin/avr-sim-harness /tmp/avr_sim.c \
        -I/usr/include/simavr -lsimavr -lelf -lm && \
    rm /tmp/avr_sim.c

# ---------------------------------------------------------------------------
# Toolchains. Installed once here, root-owned, and only read at run time: a
# job reaches /opt/pio/{platforms,packages} through symlinks in its private
# HOME (so PlatformIO's lock files land there) and works on a private copy of
# the compile cache (sandbox.pio_env). The worker user never owns a compiler
# the next job will run.
#
# This layer is deliberately independent of the worker's source, so editing
# the worker does not re-download two gigabytes of compilers.
#
#   espressif32   esp32dev             Arduino-ESP32 2.x, xtensa-esp32 GCC
#   raspberrypi   pico                 Arduino-Mbed core, arm-none-eabi GCC
#   atmelavr      uno, nanoatmega328   Arduino AVR core, avr-gcc
#   native        host tests           the image's own g++
#
# The official `raspberrypi` platform is used for the Pico: it installs from
# the PlatformIO registry like the others. The earlephilhower core needs a
# third-party platform fork fetched from GitHub and is not installed.
#
# Pruned afterwards: the ESP32-S2/S3/C3 SDKs and every Mbed variant but the
# Pico's. Neither is reachable from a board this worker accepts
# (project.BOARDS), and together they are well over a gigabyte.
# ---------------------------------------------------------------------------
ENV PIO_HOME=/opt/pio
RUN mkdir -p /tmp/toolchains && cd /tmp/toolchains && \
    printf '%s\n' \
        '[env:esp32dev]' 'platform = espressif32@^6.9.0' 'board = esp32dev' 'framework = arduino' \
        '[env:pico]' 'platform = raspberrypi@^1.16.0' 'board = pico' 'framework = arduino' \
        '[env:uno]' 'platform = atmelavr@^5.1.0' 'board = uno' 'framework = arduino' \
        '[env:nanoatmega328]' 'platform = atmelavr@^5.1.0' 'board = nanoatmega328' 'framework = arduino' \
        '[env:native]' 'platform = native@^1.2.1' 'test_framework = unity' \
        > platformio.ini && \
    PLATFORMIO_CORE_DIR=/opt/pio PLATFORMIO_SETTING_ENABLE_TELEMETRY=No \
        python -m platformio pkg install -d /tmp/toolchains && \
    rm -rf /tmp/toolchains /opt/pio/.cache /root/.cache && \
    (cd /opt/pio/packages/framework-arduinoespressif32/tools/sdk && rm -rf esp32s2 esp32s3 esp32c3) && \
    (cd /opt/pio/packages/framework-arduino-mbed/variants && \
        find . -mindepth 1 -maxdepth 1 -type d ! -name RASPBERRY_PI_PICO -exec rm -rf {} +) && \
    du -sh /opt/pio/packages/* /opt/pio/platforms/*

ENV PYTHONPATH="/app/src:/app/common/src" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
# Attribution for everything this image redistributes; reviewed by hand.
COPY cascadia-workers-firmware/THIRD-PARTY-NOTICES /app/THIRD-PARTY-NOTICES
COPY cascadia-workers-firmware/src/ /app/src/
COPY cascadia-workers-commons/src/ /app/common/src/
COPY cascadia-workers-firmware/entrypoint.sh /app/entrypoint.sh
RUN sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh

# Pre-warm through the worker's own code path: build a sketch for every board
# and run a native Unity test. Whatever the install above left out is fetched
# now, the compiled Arduino cores land in /opt/pio/build-cache (17 MB; each
# job starts from a copy, so it compiles its own sources and links), and
# Unity is kept as the seed each job's test environment is copied from. Fails the build, not the first job,
# if any board does not build here.
RUN python -m firmware_worker.main prewarm && \
    rm -rf /opt/pio/.cache /root/.cache /tmp/* && \
    chmod -R a+rX /opt/pio && \
    python -m firmware_worker.main probe

# Every worker that writes to the shared vault runs as uid 999. A worker
# creates directories there that the next one writes into (a session's staging
# folder is created by whichever stage runs first), so the uid is pinned
# rather than left to whatever `useradd -r` hands out in each base image.
RUN groupadd -r fwworker && useradd -r -u 999 -g fwworker -m fwworker && \
    mkdir -p /vault && chown fwworker:fwworker /vault
USER fwworker
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=30s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:${HEALTH_PORT:-3006}/health')"
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["--worker"]
