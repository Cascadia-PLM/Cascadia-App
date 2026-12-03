# Single Server Deployment

Everything on one machine, from published images. One compose file covers every
variation: what runs is chosen by profile, and what the application offers by
`CASCADIA_DISABLED_MODULES`. Both are lines in `.env`.

## Quick Start

```bash
npm run deploy:install        # asks what you want, checks it, writes .env
cd deploy/single-server
docker compose up -d
docker compose run --rm seed  # first administrator and any data you chose
```

By hand instead: `cp .env.example .env`, fill in the three required values, and
run the same two `docker compose` commands from this directory.

## The three choices

| Choice         | Variable                    | Values                                                                                         |
| -------------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| **Features**   | `CASCADIA_DISABLED_MODULES` | `manufacturing`, `requirements`, `system-architecture`, `design-engine`                        |
| **Containers** | `COMPOSE_PROFILES`          | `postgres`, `jobs`, `cad-python`, `design-engine`, `tools`, `demo-data`                        |
| **Data**       | `CASCADIA_SEED`             | `admin`, `catalog`, `tools`, `demo`, `demo:robot-arm`, `demo:freecad`, `demo:standard-library` |

They are independent, with these rules. The installer enforces all of them; by
hand, the server enforces the first two at start.

- `system-architecture` needs `requirements`.
- The app and the jobs worker must be given the same `CASCADIA_DISABLED_MODULES`.
  This file does that; a name the server does not know stops it.
- The design engine needs the `design-engine` and `jobs` profiles and an AI
  provider key. Run without them, switch it off.
- CAD conversion needs `jobs`, and exactly one converter:
  `CAD_CONVERTER=node | python | multi | off`. `python` and `multi` need the
  `cad-python` profile; `node` and `multi` need a release whose jobs worker has
  the built-in converter.
- The `tools` dataset needs `manufacturing` on. Any `demo` dataset needs the
  `demo-data` profile.

## What each profile starts

| Profile         | Services                                                                           |
| --------------- | ---------------------------------------------------------------------------------- |
| (always)        | `app` — web UI, API, file vault. Applies migrations before it serves.              |
| `postgres`      | `postgres`. Leave out for a managed database.                                      |
| `jobs`          | `rabbitmq`, `jobs-worker`                                                          |
| `cad-python`    | `cad-converter`                                                                    |
| `design-engine` | `cad-generator`, `freecad-runner`, `kicad-worker`, `firmware-worker`, `sim-worker` |
| `tools`         | `pgadmin`                                                                          |
| `demo-data`     | `demo-data` — a one-shot that unpacks the demo datasets                            |

The design-engine workers have no published images yet. That profile builds them
from a checkout — set `CASCADIA_SOURCE` to the repository root — and the first
build is slow.

Without the `jobs` profile there is no background work at all: imports,
notifications and CAD previews are unavailable.

## Common setups

| Setup                       | `CASCADIA_DISABLED_MODULES`                                    | `COMPOSE_PROFILES`                       |
| --------------------------- | -------------------------------------------------------------- | ---------------------------------------- |
| Engineering PLM only        | `manufacturing,requirements,system-architecture,design-engine` | `postgres,jobs,cad-python`               |
| Standard                    | `design-engine`                                                | `postgres,jobs,cad-python`               |
| Everything                  | (empty)                                                        | `postgres,jobs,cad-python,design-engine` |
| Standard, managed database  | `design-engine`                                                | `jobs,cad-python`                        |
| Standard with the demo data | `design-engine`                                                | `postgres,jobs,cad-python,demo-data`     |

For the demo data also set `CASCADIA_SEED=admin,demo`.

## Files

- `docker-compose.yml` - Every service, by profile
- `.env.example` - Configuration template

## Customization

### Change Ports

Edit `.env`:

```bash
APP_PORT=8080
POSTGRES_PORT=5433
```

### Enable pgAdmin

Add `tools` to `COMPOSE_PROFILES` in `.env`, set `PGADMIN_PASSWORD`, and run
`docker compose up -d`. It listens on http://localhost:5050.

### Persistent Storage Locations

By default, Docker manages volumes. To use specific paths:

```yaml
volumes:
  postgres_data:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /data/postgres
```
