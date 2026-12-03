# Deployment Installer

An interactive command that asks what a deployment should offer and run, checks
that the combination is one the software accepts, and writes it down.

```bash
npm run deploy:install
```

It runs from a checkout of this repository, because it reads the list of
optional modules from the application's own definitions and copies the compose
files from `docs/orchestration/deployments/`. The machine you deploy to needs
only the directory it writes.

## What it decides

Three independent choices, the same three every deployment makes:

| Choice         | What you pick                                                                                  | Where it lands                      |
| -------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------- |
| **Features**   | Which optional modules are on: Manufacturing, Requirements, System Architecture, Design Engine | `CASCADIA_DISABLED_MODULES`         |
| **Containers** | Background jobs, the CAD converter, the design-engine workers, pgAdmin                         | `COMPOSE_PROFILES`, `CAD_CONVERTER` |
| **Data**       | The first administrator, the component catalog, the tool library, demo data                    | `CASCADIA_SEED`                     |

You can take a preset or choose each one:

| Preset          | Features on                                      | Notes                                             |
| --------------- | ------------------------------------------------ | ------------------------------------------------- |
| Engineering PLM | none of the optional ones                        | Parts, documents, change orders                   |
| Standard        | Manufacturing, Requirements, System Architecture | The default                                       |
| Full            | all four                                         | Builds the five design-engine workers from source |
| Demo            | as Standard                                      | Seeds the three demo datasets                     |

## What it refuses

A combination the server would reject at start is never written to disk:

- A module switched on whose required module is off (`system-architecture`
  needs `requirements`).
- A module name the application does not declare.
- The design engine, or any CAD converter, without background jobs.
- The `node` or `multi` converter on a release whose jobs worker has no
  built-in converter.
- The `tools` dataset with Manufacturing off.

## What it writes

For **Single Server** and **Cloud Database** — one machine, with a bundled or a
managed PostgreSQL:

- `docker-compose.yml` — a copy of
  [`deployments/single-server/docker-compose.yml`](./deployments/single-server/docker-compose.yml),
  unchanged. The two deployment types differ only in the `postgres` profile.
- `.env` — the choices above, the connection strings, and generated secrets
  (`POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD`, `ENCRYPTION_KEY`).

```bash
cd deploy/single-server
docker compose up -d
docker compose run --rm seed     # first administrator and the data you chose
```

Answer yes to "Run docker compose up" and the installer runs both commands.

For **Distributed** — `infrastructure/`, `app/` and `jobs/`, each a copy of its
template under [`deployments/distributed/`](./deployments/distributed/) with its
own `.env`. The module list is written to the app and jobs servers alike.

For **Kubernetes** — the manifests described in
[`deployments/kubernetes/`](./deployments/kubernetes/), with the module list in
`configmap.yaml`.

Distributed and Kubernetes do not include the Python CAD converter or the
design-engine workers; the installer says so when your choices need them.

## Without prompts

```bash
npm run deploy:install -- --print-example > my-deployment.json
# edit it
npm run deploy:install -- --config my-deployment.json
```

The file is the installer's whole input, so it can be reviewed and reused. The
same checks run; a combination that fails them writes nothing and exits 1.

```json
{
  "deploymentType": "single-server",
  "baseUrl": "https://plm.example.com",
  "appPort": 3000,
  "nodeEnv": "production",
  "outputDir": "./deploy/single-server",
  "validateDb": false,
  "runDeploy": false,
  "postgresDb": "cascadia",
  "postgresUser": "postgres",
  "postgresPort": 5432,
  "includePgAdmin": false,
  "pgAdminPort": 5050,
  "stack": {
    "disabledModules": ["design-engine"],
    "jobs": true,
    "cadConverter": "python",
    "datasets": ["admin", "catalog"],
    "imageVersion": "v0.6.0"
  }
}
```

## Seeding on its own

`scripts/seed-datasets.mjs` is the list form of the individual seed commands. In
a deployment it is the `seed` service; in a checkout:

```bash
npm run seed -- admin catalog demo:robot-arm
```

`admin` always runs first, and every dataset is idempotent.

## Secrets

Generated secrets are shown masked at the end and written in full to `.env`
(or `secrets.yaml`). Neither file belongs in version control.

`ENCRYPTION_KEY` deserves a backup of its own: it encrypts the provider keys an
administrator enters, and they cannot be read back without it.

## Troubleshooting

- **"Unknown module(s)"** — the id is not one this release declares. The
  message lists the ones it does.
- **The app container restarts in a loop** — read its log. A module list the
  server refuses, or a populated database with no migration journal
  ([upgrading](../deployment/upgrading.md)), both stop it at start by design.
- **`seed` waits and then fails** — it waits for the app to be healthy, which
  is when migrations have been applied. Check the app first.
- **Database validation fails** — `ECONNREFUSED` is the host or port,
  `password authentication failed` the credentials, an SSL error the
  `sslmode` in the connection string.

## Files

```
scripts/deploy/
├── install.ts                # Entry point
└── lib/
    ├── stack.ts              # The three choices and every rule between them
    ├── prompts.ts            # Interactive prompts
    ├── types.ts
    ├── secrets.ts
    ├── validators/           # Config schema, database connection test
    └── generators/
        ├── env.ts            # The .env — all the installer decides for compose
        ├── docker-compose.ts # Copies the committed templates
        └── kubernetes.ts     # Kubernetes manifests
scripts/seed-datasets.mjs     # What the `seed` service runs
```
