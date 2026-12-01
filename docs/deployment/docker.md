# Docker Overview

Cascadia PLM ships as a set of Docker images built from a single monorepo. Each image's Dockerfile lives in the workspace it builds: the app image in `cascadia-app/`, the jobs worker in `cascadia-workers-job/`, the legacy CAD converter in `cascadia-workers-cad/`. Every build uses the repo root as its context. STEP/IGES conversation is part of the jobs worker image (the OCCT WebAssembly converter); the Python converter image is optional and no longer started by the default stack.

## Docker Images

| Image                                         | Dockerfile                        | Base Image                                                       | Purpose                                           | Port |
| --------------------------------------------- | --------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------- | ---- |
| `ghcr.io/cascadia-plm/cascadia-app`           | `cascadia-app/Dockerfile`         | `node:22-alpine`                                                 | Core web application (UI + API)                   | 3000 |
| `ghcr.io/cascadia-plm/cascadia-jobs-worker`   | `cascadia-workers-job/Dockerfile` | `node:22-alpine`                                                 | Background job workers + OCCT wasm CAD conversion | 3002 |
| `ghcr.io/cascadia-plm/cascadia-cad-converter` | `cascadia-workers-cad/Dockerfile` | `condaforge/miniforge3` + `debian:bookworm-slim` (digest-pinned) | Legacy Python STEP/IGES conversion (opt-in)       | 3003 |

File storage (the vault) is part of the core app process — there is no
standalone vault image. Point the app at local disk or S3 with
`VAULT_TYPE`/`VAULT_ROOT` instead.

### Building Images

```bash
# Core app
docker build -t ghcr.io/cascadia-plm/cascadia-app -f cascadia-app/Dockerfile .

# Jobs server
docker build -t ghcr.io/cascadia-plm/cascadia-jobs-worker -f cascadia-workers-job/Dockerfile .

# CAD converter (legacy, opt-in — the default stack converts in the jobs worker)
docker build -t ghcr.io/cascadia-plm/cascadia-cad-converter -f cascadia-workers-cad/Dockerfile .
```

## Multi-Stage Dockerfile Builds

All Node.js images use a four-stage build pattern to minimize image size and separate build-time from runtime dependencies.

### Core App (`cascadia-app/Dockerfile`)

**Stage 1 -- manifests**: Copies the build context and keeps only the root `package.json` and `package-lock.json` plus every top-level `cascadia-*/package.json` it finds — the workspace list is discovered, not written, so it is right for whichever edition the tree composes. Nothing else runs in it; the two install stages copy `/manifests` out of it, and BuildKit keys that copy on the files' checksum, so `npm ci` stays cached until a manifest changes.

**Stage 2 -- deps**: Takes that list with `COPY --from=manifests /manifests/ ./` and installs all npm dependencies (including devDependencies needed for the build).

**Stage 3 -- builder**: Copies dependencies and source, runs `npm run build:app -- $APP` — the `APP` build arg names the app to build, and left empty (the default) the build resolves the edition the tree composes, exactly as `npm run build` does. The builder also records that name in `.edition` and assembles the runtime tree (`scripts/`, the tsconfigs and every workspace, whole) that the production stage copies in one piece. Uses `NODE_OPTIONS="--max-old-space-size=4096"` because the Vite + Hono builds can be memory-intensive.

**Stage 4 -- production**: Reuses the same manifests stage for its production-only install, then installs `dumb-init` for proper signal handling, copies the built `.output/` directory, Drizzle config, database schema, seed scripts, and auth modules. Creates a non-root `nodejs` user (UID 1001). Runs as that user.

Key details:

- The production stage installs production dependencies only (`npm ci --omit=dev --ignore-scripts`) — the server is pre-bundled, so dev dependencies aren't needed at runtime. `tsx` and `drizzle-kit` are then added back as admin tools for running `scripts/*.ts` (seed, migrate, baseline, reset) via `docker exec`.
- The workspace sources (`cascadia-*/`, `scripts/`) are copied so those tsx-run admin scripts — including `npm run db:migrate` (and the one-time `npm run db:baseline` stamp for a pre-v0.5 database) — work inside the container.
- Storage directories `/app/storage/files` and `/app/vault` are created with correct ownership.
- Health check hits `GET /api/v1/health` on port 3000.
- Entrypoint is `scripts/docker-entrypoint.sh`, which exports `APP` from the builder's `.edition` marker unless the caller set it and then hands off to `dumb-init` for signal forwarding; the default command is `node .output/${APP}/server/index.mjs`. A compose `command:` override runs through the same entrypoint, so it sees the same `APP`.

### Jobs Server (`cascadia-workers-job/Dockerfile`)

Same four-stage pattern. Differences:

- Production stage installs additional system packages: `imagemagick` (image processing), `ghostscript` (PDF operations). LibreOffice is available as a commented-out option for office document conversions.
- Installs only production npm dependencies (`npm ci --omit=dev --ignore-scripts`), the same policy as the app image.
- Carries the OCCT 8.0.2 WebAssembly converter assets (`occt-convert.js`/`.wasm`) and its child-process entry point under `/app/occt`; `OCCT_WASM_DIR` points the conversion handler at them. Each conversion runs in a SIGKILL-able child process (~1.1 GB RSS); the handler serialises conversions across the fleet (PostgreSQL advisory lock) and within the worker (one lane), so `WORKER_CONCURRENCY` only governs other job types. `OCCT_CONVERT_TIMEOUT_MS` (default 10 min), `OCCT_MAX_RSS_MB` (default 4096) and `OCCT_MIN_AVAILABLE_MB` (default 1536) bound a conversion.
- Creates a `/app/tmp` directory for conversion scratch space.
- Default environment: `WORKER_CONCURRENCY=5`, `JOB_TYPES=*`, `JOB_TIMEOUT=300000`.
- Health check hits `GET /health` on port 3002.
- Default command runs `node .output/${APP}/server/jobs-worker.mjs`.

### CAD conversion limits (jobs worker)

STEP/IGES conversion runs in a **child process** of the jobs worker (OCCT
WebAssembly), and its wasm32 address space is capped at 4 GB. Measured peak RSS
is roughly **50x STEP file size** (53 MB -> 2.5 GB, 58 s) and **35x IGES file
size** (92 MB -> 2.9 GB, 131 s), so a file above ~60 MB cannot be converted in
this process at all. The handler refuses such a file before it waits for the
conversion lane or starts a child process, logs the projection on the job, and
fails it with a user-facing message:

> CAD file too large for server conversion: … exceeds the … MB limit (projected
> peak memory … MB). Upload a GLB/STL export or split the assembly before
> converting.

The limits live in one module (`cascadia-workers-job/src/handlers/conversion-limits.ts`)
and are tunable per deployment:

| Variable                         | Default | Meaning                                                          |
| -------------------------------- | ------- | ---------------------------------------------------------------- |
| `CAD_CONVERT_MAX_STEP_MB`        | `60`    | Refuse STEP files larger than this.                              |
| `CAD_CONVERT_MAX_IGES_MB`        | `100`   | Refuse IGES files larger than this.                              |
| `CAD_CONVERT_STEP_MEMORY_FACTOR` | `50`    | Projected peak RSS = file size x factor.                         |
| `CAD_CONVERT_IGES_MEMORY_FACTOR` | `35`    | Projected peak RSS = file size x factor.                         |
| `CAD_CONVERT_MEMORY_SAFETY_MB`   | `512`   | Headroom added to the projection before comparing with free RAM. |
| `CAD_CONVERT_MIN_AVAILABLE_MB`   | `1536`  | Floor for free RAM required, regardless of projection.           |
| `CAD_CONVERT_STEP_MS_PER_MB`     | `1100`  | Projected duration (used against the conversion timeout).        |
| `CAD_CONVERT_IGES_MS_PER_MB`     | `1430`  | Projected duration (used against the conversion timeout).        |

The child process itself additionally has `OCCT_CONVERT_TIMEOUT_MS` (default
10 min) and `OCCT_MAX_RSS_MB` (default 4096) as hard SIGKILL bounds. A future
"large model" worker class can raise these numbers in one place rather than
changing the handler.

`meshQuality` maps to the converter's single linear deflection: `preview`
1.0 mm, `standard` 0.5 mm (the viewer default), `high` 0.25 mm. The projection
above is scaled accordingly (0.7x / 1x / 1.5x).

### CAD conversion output contract

One job produces the same shape the Python worker produced:

- `cadMetadata` on the GLB row: `software`, `polygonCount`, `hasColors`, and —
  after the handler's GLB post-processor — `nodes: [{ nodeKey, name, path,
polygonCount }]`, one entry per leaf part. The GLB's leaf nodes also carry
  `extras.cascadiaNodeKey`, which the viewer uses for picking. Node keys are
  the instance path joined by `/`, with `#2`, `#3`… on repeated paths.
- A `thumbnail.png` vault row (`thumbnail` category) linked from the source,
  GLB and STL rows through `thumbnail_file_id`; the converter renders it
  in-process, so no Xvfb/browser is needed.
- A binary STL vault row, exposed as `outputFileIds` (Python-parity field), and
  the GLB as `glbFileIds`. Both are `cad_model` files; the GLB is made primary.

### CAD Converter (`cascadia-workers-cad/Dockerfile`)

Uses a two-stage build with conda-pack:

**Stage 1 -- build**: Uses `condaforge/miniforge3` to create a conda environment from `environment.yml` with `pythonocc-core>=7.7`, `pika`, `psycopg`, and `pydantic-settings`. Packs the environment with `conda-pack` into a portable tarball.

**Stage 2 -- runtime**: Uses `debian:bookworm-slim`. Installs only the runtime libraries needed for OpenCASCADE (`libgl1`, `libglib2.0-0`, `libgomp1`, X11 libs) plus `xvfb` for offscreen rendering. Unpacks the conda environment. Creates a `cadworker` user.

Key details:

- Xvfb (virtual framebuffer) is started by `entrypoint.sh` before the Python process, providing a DISPLAY for OpenGL-based thumbnail rendering.
- Health check hits the configurable `HEALTH_PORT` (default 3003).
- Default command is `--worker` which starts the RabbitMQ consumer.

## Docker Compose for Development

The root `docker-compose.yml` provides the full development stack:

```bash
# Default services (PostgreSQL + app + RabbitMQ + jobs-worker, which also
# performs STEP/IGES -> GLB conversion through the OCCT wasm converter)
docker compose up -d

# Dev jobs worker with a source mount (replaces the built jobs-worker for
# live reload)
docker compose --profile dev up -d

# Legacy Python CAD converter only — opt-in, and must not run alongside the
# Node conversion handler
docker compose --profile cad up -d

# Add pgAdmin
docker compose --profile tools up -d
```

### Development Services

| Service             | Profile | Description                                             |
| ------------------- | ------- | ------------------------------------------------------- |
| `postgres`          | default | PostgreSQL 18 database                                  |
| `app`               | default | Core app (builds from local source)                     |
| `rabbitmq`          | default | RabbitMQ with management UI                             |
| `jobs-worker`       | default | Jobs worker built from source; runs wasm CAD conversion |
| `jobs-worker-dev`   | `dev`   | Jobs worker with source mount and `tsx watch`           |
| `cad-converter-dev` | `cad`   | Legacy Python CAD converter (opt-in)                    |
| `pgadmin`           | `tools` | pgAdmin 4 for database management                       |

### Development Worker Notes

The `jobs-worker-dev` service:

- Mounts the full source tree into the container for live code updates.
- Uses `tsx watch` for automatic restart on file changes.
- Uses `host.docker.internal` to reach PostgreSQL running on the Windows host. Set `POSTGRES_HOST=postgres` if PostgreSQL also runs in Docker.
- **Must run inside Docker on Windows** due to Docker Desktop networking limitations with AMQP authentication.

The `jobs-worker` service (default profile) is the built image; it is what
converts uploaded STEP/IGES files on a fresh stack. Its vault volume is the
app's `app_vault`, so it reads the upload the app stored and writes the GLB the
app serves.

The `cad-converter-dev` service is the legacy Python path and is opt-in:

- Builds from the `cascadia-workers-cad/` Dockerfile (conda + pythonocc).
- Mounts the local `./vault` directory so it can read/write the same files as the host app.
- Health check endpoint on port 3003.
- **Do not run it together with the default `jobs-worker`**: both consume
  `conversion.cad.step-to-stl` jobs, so every file would be converted twice.

### Environment Variables

Development defaults are configured in the compose file. Override with a `.env` file at the project root:

```bash
# PostgreSQL credentials
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_DB=cascadia

# RabbitMQ credentials
RABBITMQ_USER=cascadia
RABBITMQ_PASSWORD=cascadia

# Use 'postgres' if PostgreSQL runs in Docker, 'host.docker.internal' if on host
POSTGRES_HOST=host.docker.internal
```

## Docker Compose for Production

Production deployments use the compose files under `docs/orchestration/deployments/`. These reference pre-built images rather than building from source.

### Single Server

```bash
cd docs/orchestration/deployments/single-server/
cp .env.example .env
# Edit .env: set POSTGRES_PASSWORD
docker compose up -d
```

Runs PostgreSQL + the app container on one machine. The app applies committed migrations on startup — `scripts/boot-migrate.ts` guards the migrate so a pre-v0.5 database (tables, no journal) is refused with the one command that fixes it rather than migrated blind:

```yaml
command: sh -c "tsx scripts/boot-migrate.ts && npm run serve"
```

### Production Image References

Production compose files use `image:` instead of `build:`:

```yaml
services:
  app:
    image: ghcr.io/cascadia-plm/cascadia-app:${APP_VERSION:-latest}
```

Before deploying, push your images to a registry or build them on each host:

```bash
# Build and tag
docker build -t ghcr.io/cascadia-plm/cascadia-app:1.0.0 -f cascadia-app/Dockerfile .
docker build -t ghcr.io/cascadia-plm/cascadia-jobs-worker:1.0.0 -f cascadia-workers-job/Dockerfile .

# Push to a private registry (substitute your own host)
docker tag ghcr.io/cascadia-plm/cascadia-app:1.0.0 registry.example.com/cascadia-app:1.0.0
docker push registry.example.com/cascadia-app:1.0.0
```

## Volumes

All services use named Docker volumes for persistent data:

| Volume          | Service  | Mount Point                | Purpose               |
| --------------- | -------- | -------------------------- | --------------------- |
| `postgres_data` | postgres | `/var/lib/postgresql/data` | Database files        |
| `app_storage`   | app      | `/app/storage`             | General file storage  |
| `app_vault`     | app      | `/app/vault`               | Vault file storage    |
| `rabbitmq_data` | rabbitmq | `/var/lib/rabbitmq`        | Message queue data    |
| `pgadmin_data`  | pgadmin  | `/var/lib/pgadmin`         | pgAdmin configuration |

To use host-mounted paths instead of Docker-managed volumes:

```yaml
volumes:
  postgres_data:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /data/postgres
```

## Health Checks

All services include Docker health checks:

| Service       | Endpoint                                       | Interval | Start Period |
| ------------- | ---------------------------------------------- | -------- | ------------ |
| PostgreSQL    | `pg_isready`                                   | 10s      | 30s          |
| Core App      | `GET /api/v1/health`                           | 30s      | 40s          |
| Jobs Server   | `GET /health`                                  | 30s      | 20s          |
| RabbitMQ      | `rabbitmq-diagnostics check_port_connectivity` | 30s      | 30s          |
| CAD Converter | Python `urllib` to `/health`                   | 30s      | 60s          |

## Networking

Production compose files use isolated bridge networks:

```yaml
networks:
  cascadia-internal:
    driver: bridge
```

For distributed deployments, each component stack defines its own network. Services communicate across hosts via exposed ports and environment-variable-configured URLs.

## Security Considerations

- All Node.js images run as non-root user `nodejs` (UID 1001).
- The CAD converter runs as non-root user `cadworker`.
- Production compose files use `${VAR:?error}` syntax to enforce required secrets.
- Never commit `.env` files containing credentials to version control.
- In production, consider Docker secrets or an external secrets manager instead of environment variables.

## Common Operations

```bash
# View logs
docker compose logs -f app
docker compose logs -f jobs-worker-dev

# Restart a service
docker compose restart app

# Apply committed migrations (the upgrade path; boot runs this too)
docker compose exec app npm run db:migrate

# Run seed scripts
docker compose exec app npm run db:seed

# Open a shell in the app container
docker compose exec app sh

# Remove all containers and volumes (destructive)
docker compose down -v
```
