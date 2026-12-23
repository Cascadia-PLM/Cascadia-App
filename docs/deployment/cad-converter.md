# CAD Conversion

Cascadia converts STEP and IGES files into GLB (and, when asked, STL) so the
browser can show them. Two converters can do that work, and one setting says
which a deployment runs.

## Choosing the converter

`CAD_CONVERTER` is read by the app, by the Node.js jobs worker and by the
Python converter. **Give all of them the same value** — each acts on its own
copy, and nothing checks that they agree.

| Value    | What converts                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------ |
| `node`   | The OCCT WebAssembly converter built into the jobs worker. **The default.** No Python container.       |
| `python` | The [Python converter service](#the-python-converter-service) only. The jobs worker converts nothing.  |
| `multi`  | The built-in converter first; what is beyond it is [handed to the Python converter](#multi-hand-over). |
| `off`    | Nothing. Conversion requests are refused with `503` and the error code `FEATURE_DISABLED`.             |

An unrecognised value stops the process at startup rather than falling back to
a default: a typo would otherwise queue work for a converter that is not
there.

|                                  | Built-in (`node`)                            | Python                |
| -------------------------------- | -------------------------------------------- | --------------------- |
| Outputs                          | GLB, STL, PNG preview                        | GLB, STL, PNG preview |
| One mesh per solid (`decompose`) | No                                           | Yes                   |
| Mesh quality                     | Linear deflection                            | Linear and angular    |
| Largest file                     | 60 MB STEP, 100 MB IGES (tunable, see below) | What the host can fit |
| Conversions at once              | One per deployment, in the order requested   | `WORKER_CONCURRENCY`  |
| Needs                            | The jobs worker, with 2-4 GB to spare        | Its own container     |

Both store a model the rest of the application reads the same way, so a part
can go through either converter from one revision to the next:

- **One frame.** Vertex data in the coordinates the CAD authored, in
  millimetres, under one root node that turns CAD Z-up into glTF Y-up. The
  viewer, revision compare and the work-instruction animations assume it.
- **One way of naming parts.** Each solid is a glTF node carrying
  `cascadiaNodeKey`, `cascadiaPartName` and `cascadiaPath`, and the file's
  vault row carries the matching manifest that
  `GET /api/v1/files/:fileId/cad-nodes` resolves against the BOM.
- **STL in millimetres, on the CAD's own axes.**

They are not byte for byte alike. Each tessellates its own way, so triangle
counts differ. The built-in converter keeps the assembly tree and names a part
by its instance path from the root, where the Python converter names it by
product name, so the keys one writes are not the keys the other writes — the
BOM matching resolves both. And a part with no colour in its source gets a
steel-blue material from the Python converter and none from the built-in one.

## The built-in converter

The converter is a WebAssembly build of OpenCASCADE that ships inside the jobs
worker image (`ghcr.io/cascadia-plm/cascadia-jobs-worker`). The worker runs
each conversion in a child process, which it kills if the conversion outruns
its deadline or its memory ceiling, or if the job is cancelled.

In a source checkout the converter's two files are not in the repository.
`npm run occt:fetch` downloads them from the pinned release
(`cascadia-workers-job/occt/converter-release.env`) and verifies their
digests; the worker warns at startup when they are missing.

### What the jobs worker needs

- **The vault, exactly as the app has it.** The worker reads the uploaded file
  and writes the GLB back. With local storage that means the same volume
  mounted at the same `VAULT_ROOT`; with S3, the same `VAULT_TYPE` and `S3_*`
  variables (`S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`,
  `S3_KEY_PREFIX`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`); with Azure
  Blob Storage, the same `VAULT_TYPE` and `AZURE_*` variables. A worker that
  cannot reach the vault fails every conversion.

  Local and S3 vaults have been run end to end. The S3 run was against an
  S3-compatible server (SeaweedFS 4.48, path-style addressing, explicit
  credentials): the worker read the uploaded STEP out of the bucket, wrote the
  GLB and its thumbnail back, and the app served both. It has not been run
  against AWS S3 itself, or with credentials taken from an instance role.

- **Memory.** A conversion takes between one and three gigabytes while it
  runs. The worker refuses to start one with less than 1.5 GB free, and a
  container with a memory limit below about 4 GB will refuse the larger files
  the size limits otherwise allow.

### One conversion at a time, in order

Two conversions on one host is how a worker gets OOM-killed, so the deployment
runs one at a time: one per worker process, and one across all workers through
a PostgreSQL advisory lock.

They run in the order they were requested. A conversion that cannot start yet —
another is running, or an earlier request is still waiting — does not wait
inside the worker. It goes back to the queue: status `pending`, with the
progress message "Waiting for its turn: another CAD conversion goes first".
When a conversion ends, the worker that ran it delivers the oldest waiting one
at once, so the line moves without polling. As a backstop, every waiting
conversion is also delivered again once a minute, which is what restarts the
line if a worker dies between finishing one conversion and starting the next.

Waiting costs a conversion neither an attempt nor any of its timeout, and it
holds none of the worker's concurrency, so a backlog of uploads does not delay
other job types.

Two details of "in order":

- A conversion that failed and is waiting out its retry delay is not in the
  line until the delay ends; then it is back at the place its request time
  gives it. A file that must wait a minute for memory does not hold up the
  ones behind it.
- Requests that reach an idle converter within the same few milliseconds may
  start in either order.

### Limits

Peak memory and run time both scale with the source file. Measured on the
pinned release, producing GLB and STL at `standard` quality:

| Source       | Time    | Peak memory |
| ------------ | ------- | ----------- |
| 17.5 MB STEP | 39.1 s  | 1116 MB     |
| 53.3 MB STEP | 99.3 s  | 2519 MB     |
| 91.6 MB IGES | 197.4 s | 2887 MB     |

The converter is a 32-bit WebAssembly process and cannot grow past 4 GB, so a
file is checked before any work starts. All of these are environment variables
of the jobs worker:

| Variable                         | Default  | Meaning                                                                |
| -------------------------------- | -------- | ---------------------------------------------------------------------- |
| `CAD_CONVERT_MAX_STEP_MB`        | `60`     | Refuse STEP files larger than this.                                    |
| `CAD_CONVERT_MAX_IGES_MB`        | `100`    | Refuse IGES files larger than this.                                    |
| `CAD_CONVERT_STEP_MEMORY_FACTOR` | `50`     | Projected peak memory = file size x factor.                            |
| `CAD_CONVERT_IGES_MEMORY_FACTOR` | `35`     | Projected peak memory = file size x factor.                            |
| `CAD_CONVERT_MEMORY_SAFETY_MB`   | `512`    | Headroom added to the projection before comparing it with free memory. |
| `CAD_CONVERT_MIN_AVAILABLE_MB`   | `1536`   | Free memory required whatever the projection says.                     |
| `CAD_CONVERT_STEP_MS_PER_MB`     | `2000`   | Projected run time, compared with the deadline below.                  |
| `CAD_CONVERT_IGES_MS_PER_MB`     | `2200`   | Projected run time, compared with the deadline below.                  |
| `OCCT_CONVERT_TIMEOUT_MS`        | `480000` | Deadline for the converter process. It is killed when this passes.     |
| `OCCT_MAX_RSS_MB`                | `4096`   | Memory ceiling for the converter process. It is killed above this.     |

The deadline is capped two minutes below the job type's own ten-minute
timeout, whatever it is set to, so that it is always the converter's deadline
that fires and the job's error says what happened ("the converter was still
running after 480 s") instead of a bare time-out. A conversion stopped by the
deadline is retried.

`meshQuality` maps to the converter's one linear deflection — `preview`
1.0 mm, `standard` 0.5 mm, `high` 0.25 mm — and scales both projections by
0.7x, 1x and 1.5x. STL is a second pass over the source, so a conversion that
asks only for GLB (`CAD_DEFAULT_OUTPUT_FORMATS=glb`) takes roughly half the
time.

### When a conversion does not finish

What the job does depends on why it stopped. The error on the job is written
for the person who uploaded the file. "Retried" means the job's ordinary
schedule: two attempts in all, the second a minute after the first.

| Why it stopped                                           | `node`                                    | `multi`     |
| -------------------------------------------------------- | ----------------------------------------- | ----------- |
| File over the size limit, or projected past the deadline | Fails at once; no retry would change it   | Handed over |
| `decompose` requested                                    | Fails at once                             | Handed over |
| Converter killed at its memory ceiling                   | Fails at once; it would hit it again      | Handed over |
| Converter passed its deadline                            | Retried                                   | The same    |
| Not enough free memory right now                         | Retried                                   | The same    |
| Converter process died without an answer                 | Retried                                   | The same    |
| Converter could not read or mesh the file                | Fails at once                             | The same    |
| Converter not installed on the jobs worker               | Fails at once; the worker's log says more | The same    |
| Vault or database error while storing the result         | Retried                                   | The same    |
| Job cancelled                                            | Cancelled; the converter is killed        | The same    |

<a id="multi-hand-over"></a>

### `multi`: handing a job to the Python converter

In `multi` the built-in converter takes every conversion first and hands over
only what is beyond it and within the Python converter's reach — the first
three rows above: a file over the size limit or projected past the deadline, a
decomposition, and a conversion that ran into the 4 GB WebAssembly memory
ceiling. Everything else stays where it is. A time-out, a crash or a memory
shortage is retried by the built-in converter, and a file OpenCASCADE cannot
read fails: the Python converter runs the same kernel, and would spend minutes
and gigabytes reaching the same answer.

A handed-over job stays the same job — the same id the uploader is polling —
but changes type, from `conversion.cad.step-to-stl` to
`conversion.cad.step-to-stl.python`, shown in the jobs list as "CAD to STL
Conversion (Python fallback)". Its attempt is given back, so the Python
converter gets the full retry schedule, and its new type's routing key is one
only the Python converter consumes: a retry cannot send it back to the
converter that gave it up.

A handed-over job keeps that type for as long as the deployment stays in
`multi`. If the deployment moves to `python`, the Python converter still
converts it. If it moves to `node`, the jobs worker takes it back: the job
returns to its ordinary type and to its place in line, and the built-in
converter either converts it or refuses it for the reason that sent it away
("this file is over the size limit"), like any other conversion.

A message published before a job changed type is dropped when it arrives: a
worker only starts a job if the delivery names the type the job has now. So a
copy left in a queue from before a hand-over, or from before a return, cannot
run the job under the converter it was taken from.

### Changing mode, and upgrading

Releases before the built-in converter ran the Python converter for every
conversion. Upgrading past that point changes the default to `node`:

- **To keep the Python converter**, set `CAD_CONVERTER=python` on the app, the
  jobs worker and the converter, and start the converter with its profile
  (`docker compose --profile cad-python up -d`).
- **To move to the built-in converter**, stop and remove the old converter
  container. In `docker-compose.yml` its service moved behind the `cad-python`
  profile, and `docker compose up -d` does not stop a container that is
  already running just because its service is no longer selected. Then delete
  its `cad-worker` queue in RabbitMQ: it is durable, and one left behind by a
  converter that predates this setting stays bound and collects a copy of
  every conversion job.
- A converter image old enough to ignore `CAD_CONVERTER` keeps consuming
  conversions in every mode. Each job is still converted once, because a job
  can only be claimed once, but by whichever converter got there first.

The jobs worker's queue is named after the set of job types it handles, and
the mode changes that set. So a mode change gives the worker a new queue and
leaves the old one bound and unconsumed — delete it, or pin
`WORKER_QUEUE_NAME`; see [Upgrading](./upgrading.md).

Before switching to `off`, let queued conversions finish or cancel them:
nothing will consume them afterwards.

## The Python converter service

Opt-in. Run it for `CAD_CONVERTER=python`, or beside the built-in converter
for `multi`. It is the only converter that decomposes an assembly into one
mesh per solid, and it scales separately from the jobs worker.

```bash
CAD_CONVERTER=python docker compose --profile cad-python up -d
```

The service is a Python process that converts STEP and IGES files into STL and GLB using pythonocc-core (the Python binding for OpenCASCADE). It runs as a RabbitMQ consumer, processing jobs submitted by the main Cascadia application.

Everything from here to the end of the page describes that service, not the built-in converter.

## Overview

| Attribute      | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Language       | Python 3.11                                                    |
| CAD Engine     | pythonocc-core >= 7.7 (OpenCASCADE)                            |
| Message Broker | RabbitMQ (pika)                                                |
| Database       | PostgreSQL (psycopg)                                           |
| Configuration  | pydantic-settings                                              |
| Docker Base    | condaforge/miniforge3 (build) + debian:bookworm-slim (runtime) |
| Default Port   | 3003 (health check only)                                       |
| Source Path    | `cascadia-workers-cad/`                                        |

## What It Does

1. Consumes conversion jobs from RabbitMQ — all of them in `python` mode, only the handed-over ones in `multi`
2. Reads the source STEP/IGES file from the vault filesystem
3. Tessellates the CAD geometry into triangle meshes
4. Produces STL (mesh) and GLB (mesh with per-face colors) output files
5. Optionally decomposes assemblies into individual parts with transforms
6. Generates PNG thumbnails via offscreen OpenGL rendering (Xvfb)
7. Writes output files back to the vault and creates `vault_files` database records
8. Updates job status in the `jobs` table

## Architecture

```
+------------------+       +------------+       +------------------+
|  Cascadia App    | --->  |  RabbitMQ  | --->  |  CAD Converter   |
|  (submit job)    |       |  (queue)   |       |  (Python worker) |
+------------------+       +------------+       +--------+---------+
                                                         |
                                    +--------------------+----+
                                    |                         |
                              +-----v------+           +-----v------+
                              | PostgreSQL |           | Vault FS   |
                              | (job state)|           | (CAD files)|
                              +------------+           +------------+
```

## Prerequisites

- RabbitMQ running and accessible
- PostgreSQL running with the Cascadia schema
- Vault filesystem accessible (mounted volume)
- Docker (for containerized deployment)

## Docker Image Build

The Dockerfile uses a two-stage build to package the conda environment into a slim Debian runtime image.

### Stage 1: Build Environment

Uses `condaforge/miniforge3` to create a conda environment from `environment.yml`:

```yaml
name: cad-converter
channels:
  - conda-forge
  - defaults
dependencies:
  - python=3.11
  - pythonocc-core>=7.7
  - pip
  - pip:
      - pika>=1.3
      - 'psycopg[binary]>=3.1'
      - pydantic>=2.0
      - pydantic-settings>=2.0
      - pytest>=7.0
```

The environment is then packed with `conda-pack` into a portable tarball.

### Stage 2: Slim Runtime

Uses `debian:bookworm-slim` with only the runtime libraries needed for OpenCASCADE:

- `libgl1` -- OpenGL
- `libglib2.0-0` -- GLib
- `libgomp1` -- OpenMP (parallel tessellation)
- `libx11-6`, `libxext6`, `libxrender1` -- X11 (for Xvfb)
- `xvfb` -- Virtual framebuffer for offscreen rendering

The packed conda environment is extracted into `/venv` and added to PATH.

### Build Command

```bash
cd cascadia-workers-cad/
docker build -t ghcr.io/cascadia-plm/cascadia-cad-converter .
```

Or from the project root using the development compose file:

```bash
docker compose --profile cad-python build cad-converter-dev
```

The resulting image is approximately 1-2 GB (mostly OpenCASCADE libraries).

## Entrypoint

The `entrypoint.sh` script:

1. Starts Xvfb (virtual framebuffer) on display `:99` with a 512x512x24 screen
2. Exports `DISPLAY=:99` so OpenGL operations use the virtual display
3. Launches `python -m cad_converter.main` with signal forwarding
4. Cleans up Xvfb on shutdown

Xvfb is required because pythonocc's thumbnail rendering uses OpenGL, which needs a display even in headless environments.

## Configuration

All configuration is via environment variables (case-insensitive, no prefix):

| Variable                    | Default                                                  | Description                                                          |
| --------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------- |
| `DATABASE_URL`              | `postgresql://postgres:postgres@localhost:5432/cascadia` | PostgreSQL connection string                                         |
| `RABBITMQ_URL`              | `amqp://localhost:5672`                                  | RabbitMQ connection string                                           |
| `VAULT_ROOT`                | `/vault`                                                 | Root directory for vault file storage                                |
| `WORKER_CONCURRENCY`        | `2`                                                      | Maximum concurrent jobs (RabbitMQ prefetch count)                    |
| `JOB_TIMEOUT`               | `600000`                                                 | Job timeout in milliseconds (10 minutes)                             |
| `CLAIM_RETRY_DELAY_SECONDS` | `5`                                                      | Pause before requeueing a delivery whose claim hit a database error  |
| `POISON_EXIT_GRACE_MS`      | `60000`                                                  | Grace after a job's timeout before the worker restarts itself        |
| `EXIT_ON_HUNG_JOB`          | `true`                                                   | Whether a job still hung after that grace restarts the worker        |
| `HEALTH_PORT`               | `3003`                                                   | HTTP health check port                                               |
| `CAD_CONVERTER`             | `node`                                                   | The deployment's converter mode; decides which routing keys it binds |
| `MESH_LINEAR_DEFLECTION`    | `0.1`                                                    | Default tessellation linear deflection (mm)                          |
| `MESH_ANGULAR_DEFLECTION`   | `0.5`                                                    | Default tessellation angular deflection (rad)                        |
| `STL_FORMAT`                | `binary`                                                 | STL output format: `binary` or `ascii`                               |

## Development Setup

### Using Docker Compose (Recommended)

The root `docker-compose.yml` includes a development service:

```bash
# Start RabbitMQ first
docker compose up -d rabbitmq

# Start the CAD converter
CAD_CONVERTER=python docker compose --profile cad-python up cad-converter-dev -d

# Check logs
docker logs -f cascadia-cad-converter-dev
```

The development service:

- Builds from `cascadia-workers-cad/Dockerfile`
- Mounts the local `./vault` directory into the container at `/vault`
- Uses `host.docker.internal` for PostgreSQL when it runs on the host (set `POSTGRES_HOST=postgres` if PostgreSQL also runs in Docker)
- Exposes health check on port 3003

### CLI Mode (Local Testing)

The converter also supports standalone CLI conversion without RabbitMQ:

```bash
# From within the conda environment or container
python -m cad_converter.main convert input.step -o ./output/ -q standard
python -m cad_converter.main convert input.step -o ./output/ --decompose --quality high
python -m cad_converter.main convert input.iges -o ./output/ --ascii
```

CLI options:

- `-o, --output` -- Output directory (default: `./output`)
- `-q, --quality` -- Mesh quality: `preview`, `standard`, `high`
- `--decompose` -- Decompose assembly into individual parts
- `--ascii` -- Write ASCII STL instead of binary

## Production Deployment

### Standalone Container

```bash
docker run -d \
  --name cascadia-cad-converter \
  --restart unless-stopped \
  -e DATABASE_URL=postgresql://cascadia:PASSWORD@db-host:5432/cascadia \
  -e RABBITMQ_URL=amqp://cascadia:PASSWORD@rabbitmq-host:5672/cascadia \
  -e VAULT_ROOT=/vault \
  -e WORKER_CONCURRENCY=2 \
  -v /path/to/vault:/vault \
  -p 3003:3003 \
  ghcr.io/cascadia-plm/cascadia-cad-converter
```

### In the Distributed Deployment

Add the CAD converter as an additional worker alongside the Node.js jobs workers. It consumes from the same RabbitMQ instance but binds to `jobs.conversion.cad.#` routing keys only.

```yaml
# Add to the jobs docker-compose.yml
cad-converter:
  image: ghcr.io/cascadia-plm/cascadia-cad-converter:latest
  restart: unless-stopped
  environment:
    DATABASE_URL: ${DATABASE_URL}
    RABBITMQ_URL: ${RABBITMQ_URL}
    VAULT_ROOT: /vault
    WORKER_CONCURRENCY: 2
    HEALTH_PORT: 3003
  volumes:
    - vault_data:/vault
  healthcheck:
    test:
      [
        'CMD',
        'python',
        '-c',
        "import urllib.request; urllib.request.urlopen('http://localhost:3003/health')",
      ]
    interval: 30s
    timeout: 5s
    retries: 3
    start_period: 60s
```

### In Kubernetes

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cascadia-cad-converter
  namespace: cascadia
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cascadia-cad-converter
  template:
    metadata:
      labels:
        app: cascadia-cad-converter
    spec:
      containers:
        - name: cad-converter
          image: ghcr.io/cascadia-plm/cascadia-cad-converter:latest
          env:
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef:
                  name: cascadia-secrets
                  key: database-url
            - name: RABBITMQ_URL
              valueFrom:
                secretKeyRef:
                  name: cascadia-secrets
                  key: rabbitmq-url
            - name: VAULT_ROOT
              value: /vault
            - name: WORKER_CONCURRENCY
              value: '2'
          resources:
            requests:
              cpu: '500m'
              memory: '1Gi'
            limits:
              cpu: '2000m'
              memory: '4Gi'
          livenessProbe:
            httpGet:
              path: /health
              port: 3003
            initialDelaySeconds: 60
            periodSeconds: 30
          volumeMounts:
            - name: vault
              mountPath: /vault
      volumes:
        - name: vault
          persistentVolumeClaim:
            claimName: cascadia-vault-pvc
```

Note the higher memory limits -- CAD tessellation of large assemblies can be memory-intensive.

## RabbitMQ Topology

The worker declares and binds to the following RabbitMQ topology (matching the Node.js client):

| Resource | Type              | Name                                              |
| -------- | ----------------- | ------------------------------------------------- |
| Exchange | topic             | `jobs.topic`                                      |
| Exchange | fanout            | `jobs.dlx` (dead letter)                          |
| Queue    | durable           | `jobs.dead-letter`                                |
| Queue    | durable, priority | `cad-worker` (shared by every converter instance) |

Every converter instance consumes from the one `cad-worker` queue, so several instances compete for jobs and each job is delivered once. What the queue is bound to on the `jobs.topic` exchange depends on `CAD_CONVERTER`:

| Mode            | Bindings                                                 |
| --------------- | -------------------------------------------------------- |
| `python`        | `jobs.conversion.cad.#` and `jobs.conversion.cad-python` |
| `multi`         | `jobs.conversion.cad-python` only                        |
| `node` or `off` | none — the worker runs and consumes nothing              |

At startup the worker removes both bindings and adds back its mode's, so a converter restarted after a mode change does not keep receiving the previous mode's jobs.

### Message Format

The worker expects messages matching the `JobMessage` schema:

```json
{
  "jobId": "uuid",
  "type": "conversion.cad",
  "priority": 5,
  "attemptNumber": 1
}
```

The full job payload is fetched from the `jobs` table in PostgreSQL, not from the message body.

## Mesh Quality Presets

| Preset     | Linear Deflection (mm) | Angular Deflection (rad) | Use Case                                         |
| ---------- | ---------------------- | ------------------------ | ------------------------------------------------ |
| `preview`  | 0.5                    | 1.0                      | Quick preview, small file size                   |
| `standard` | 0.1                    | 0.5                      | Default, good balance of quality and performance |
| `high`     | 0.01                   | 0.1                      | High-fidelity visualization, large file size     |

Quality can be set per-job via the `meshQuality` field in the job payload. Defaults to `standard`.

## Output Formats

Each job's payload names the formats to store in `outputFormats` (`glb`,
`stl`). The app fills it in from the request, or from its own
`CAD_DEFAULT_OUTPUT_FORMATS` setting — the converter reads no such variable; see
[CAD Conversion Output](../orchestration/configuration.md#cad-conversion-output).
A payload without it (queued before the field existed, or submitted by a
module that does not set it) stores both. When none of the
requested formats can be stored — GLB asked of an IGES file, or a STEP whose GLB
step failed — the converter stores the STL instead, logs why, and sets
`stlFallback: true` in the job result.

## Health Check

The worker runs an HTTP health server on a configurable port (default 3003):

```
GET /health
```

Response:

```json
{
  "status": "ok",
  "service": "cad-converter",
  "active_jobs": 0,
  "connected": true
}
```

Returns HTTP 200 when healthy, 503 when shutting down. Docker and Kubernetes health checks use this endpoint.

## Graceful Shutdown

On receiving SIGTERM or SIGINT:

1. The worker stops consuming new messages from RabbitMQ
2. Waits up to 30 seconds for active jobs to complete
3. Closes the RabbitMQ connection
4. Closes the PostgreSQL connection
5. Xvfb is killed by the entrypoint script

## Security

- The container runs as non-root user `cadworker`
- No ports are exposed except the health check (3003)
- The vault directory is mounted read/write for output files
- Database credentials are passed via environment variables

## Troubleshooting

### Worker Not Connecting to RabbitMQ

```bash
docker logs cascadia-cad-converter
```

Look for `RabbitMQ connection failed`. Common causes:

- Wrong `RABBITMQ_URL`
- RabbitMQ not started yet (the worker retries every 5 seconds)
- Network connectivity issues between the worker and RabbitMQ host

### CAD File Not Found

Error: `CAD file not found on disk: /vault/path/to/file.step`

- Verify `VAULT_ROOT` matches the mount point in the Docker volume
- Check that the vault directory is mounted correctly: `docker exec <container> ls /vault`
- Windows-generated paths with backslashes are normalized to forward slashes automatically

### Tessellation Fails on Specific Files

Some STEP files may have invalid geometry. Check the worker logs for OpenCASCADE errors. The worker will mark the job as failed in the database and log the error.

### Out of Memory

Large assemblies with high-quality tessellation can consume significant memory. Solutions:

- Increase container memory limits
- Use `preview` or `standard` quality instead of `high`
- Reduce `WORKER_CONCURRENCY` to process fewer files simultaneously

### Xvfb Issues

If thumbnails fail to generate but conversions succeed, the issue is likely with Xvfb. Thumbnail generation is non-blocking -- the conversion will complete without a thumbnail if rendering fails. Check for:

- Missing X11 libraries in the container
- Xvfb not starting (check entrypoint logs)
