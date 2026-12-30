# Configuration

All configuration options for Cascadia PLM, from environment variables to the runtime configuration system.

## Environment variables

Cascadia uses a `.env` file at the project root for local development. Copy `.env.example` to `.env` and customize:

```bash
cp .env.example .env
```

### Required variables

These must be set for the application to start:

| Variable       | Description                  | Example                                                  |
| -------------- | ---------------------------- | -------------------------------------------------------- |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://postgres:postgres@localhost:5432/cascadia` |

There is no session-secret variable: sessions are opaque random tokens stored
hashed in the database, so no signing key exists to configure or rotate.

### Application settings

| Variable    | Default                       | Description                                           |
| ----------- | ----------------------------- | ----------------------------------------------------- |
| `NODE_ENV`  | `production`                  | Environment mode: `development`, `production`, `test` |
| `PORT`      | `3000`                        | HTTP port                                             |
| `BASE_URL`  | `http://localhost:3000`       | Public URL of the application                         |
| `LOG_LEVEL` | `debug` (dev) / `info` (prod) | Logging verbosity: `debug`, `info`, `warn`, `error`   |

### File storage (Vault)

Cascadia stores uploaded files (CAD models, documents, drawings) in a vault. By default, the vault uses local filesystem storage.

| Variable     | Default   | Description                               |
| ------------ | --------- | ----------------------------------------- |
| `VAULT_TYPE` | `local`   | Storage backend: `local`, `s3` or `azure` |
| `VAULT_ROOT` | `./vault` | Root directory for local vault storage    |

#### S3 storage

To use S3 (or S3-compatible storage like MinIO):

```bash
VAULT_TYPE=s3
S3_BUCKET=cascadia-vault
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
S3_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
S3_ENDPOINT=                        # Leave empty for AWS; set for MinIO (e.g., http://localhost:9000)
S3_FORCE_PATH_STYLE=false           # Set true for MinIO
```

#### Azure Blob Storage

```bash
VAULT_TYPE=azure
AZURE_STORAGE_CONTAINER=cascadia-vault   # Must already exist
AZURE_STORAGE_ACCOUNT=mystorageaccount   # Signs in with the managed identity
# ...or, instead of the account name:
# AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net
```

See [Azure Blob Storage](../features/file-vault.md#azure-blob-storage) for the role the identity needs and the other ways to sign in.

### Database SSL/TLS

| Variable                | Default | Description                                 |
| ----------------------- | ------- | ------------------------------------------- |
| `DATABASE_CA_CERT_PATH` | -       | Path to CA certificate for SSL verification |

SSL is enabled automatically in production (`NODE_ENV=production`) unless connecting via Cloud SQL Unix socket. Provide a CA certificate path for strict verification, or the driver falls back to `ssl: 'require'`.

### Database Connections

`DATABASE_POOL_MAX` (default `10`) limits the connections each process opens, and
`DATABASE_IDLE_TRANSACTION_TIMEOUT_MS` (default `60000`) how long a transaction
may sit idle. How to size them:
[Configuration Reference](../orchestration/configuration.md#database-connections).

### Security

| Variable         | Description                                                           |
| ---------------- | --------------------------------------------------------------------- |
| `ENCRYPTION_KEY` | AES-256 key for encrypting sensitive data at rest (64 hex characters) |

Generate an encryption key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

This key is optional for development but should always be set in production: it encrypts sensitive values like admin-entered provider API keys before they are stored. When it is unset, those values are stored in plaintext in the database and the server logs a warning.

### Background jobs (RabbitMQ)

Background jobs are optional and only needed for features like email notifications, CAD conversion, and scheduled tasks.

| Variable             | Default  | Description                                   |
| -------------------- | -------- | --------------------------------------------- |
| `RABBITMQ_URL`       | -        | AMQP connection string                        |
| `WORKER_CONCURRENCY` | `5`      | Maximum concurrent jobs per worker            |
| `JOB_TYPES`          | `*`      | Job types to process (comma-separated or `*`) |
| `JOB_TIMEOUT`        | `300000` | Default job timeout in milliseconds           |

Development setup with Docker:

```bash
# Start RabbitMQ
docker compose up -d rabbitmq

# Start the jobs worker (in a separate terminal)
npm run jobs:worker:dev
```

The default `.env.example` ships with `RABBITMQ_URL=amqp://cascadia:cascadia@localhost:5672`.

### Email (SMTP)

Required for notification jobs in production. In development, emails are logged to the console.

| Variable    | Default                  | Description                               |
| ----------- | ------------------------ | ----------------------------------------- |
| `SMTP_HOST` | -                        | SMTP server hostname                      |
| `SMTP_PORT` | `587`                    | SMTP port (587 for STARTTLS, 465 for SSL) |
| `SMTP_USER` | -                        | SMTP username                             |
| `SMTP_PASS` | -                        | SMTP password                             |
| `SMTP_FROM` | `noreply@cascadia.local` | Default "From" address                    |

### OAuth providers (optional)

Cascadia supports OAuth login via GitHub and Google. It is optional -- local email/password authentication works without it. A provider signs in people who already have an account; it creates accounts only if `OAUTH_SIGNUP_PROVIDERS` names it -- see [OAuth Providers](../orchestration/configuration.md#oauth-providers-optional).

| Variable                 | Description                                                                        |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `GITHUB_CLIENT_ID`       | GitHub OAuth application client ID                                                 |
| `GITHUB_CLIENT_SECRET`   | GitHub OAuth application client secret                                             |
| `OAUTH_SIGNUP_PROVIDERS` | Providers whose first sign-in creates an account (`github`, `google`). Unset: none |

There is no separate redirect-URI variable: the callback URL is derived from `BASE_URL`.

To set up GitHub OAuth:

1. Create an OAuth App under GitHub **Settings -> Developer settings -> OAuth Apps**.
2. Set the authorization callback URL to `{BASE_URL}/api/v1/auth/callback/github` -- for a default local install, `http://localhost:3000/api/v1/auth/callback/github`.
3. Copy the Client ID, generate a Client Secret, and add both to your `.env` file.
4. Make sure `BASE_URL` matches the origin the browser reaches Cascadia on, or the callback will not match what you registered.

Both variables are required. The login page shows the GitHub button either way, but clicking it fails until both are set.

**Azure AD sign-in is not implemented.** It is a long-term roadmap item (see [cascadia-feature-list.md](../../cascadia-feature-list.md)). The `AZURE_*` variables above configure the file vault only.

### AI providers (optional)

Cascadia includes an AI chatbot and design engine that require API keys from supported providers.

| Variable            | Description                          |
| ------------------- | ------------------------------------ |
| `OPENAI_API_KEY`    | OpenAI API key for GPT models        |
| `ANTHROPIC_API_KEY` | Anthropic API key for Claude models  |
| `DEEPSEEK_API_KEY`  | DeepSeek API key for DeepSeek models |

At least one of `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` is required for AI features. If neither is set, the AI chatbot panel is hidden but the rest of the application works normally. AI CAD generation (the design engine's FreeCAD stages and the part **Generate CAD** action) uses the same provider and has no key of its own — see [CAD Services](../features/cad-services.md).

AI settings can also be configured per-program via the Admin UI at `/admin/ai`. The `ai_settings` database table stores provider configuration that can override environment variables.

### CAD conversion

CAD conversion runs in the Node.js jobs worker: STEP/IGES files are tessellated
into GLB by an OCCT WebAssembly converter, with no Python environment and no
separate converter image. Start the jobs worker (or the default Docker stack,
which includes it):

```bash
# Host dev: fetch the converter once, then RabbitMQ + the Node.js jobs worker
npm run occt:fetch
npm run jobs:worker:dev

# Or the full container stack (postgres, app, rabbitmq, jobs-worker)
docker compose up -d
```

The converter's two files are downloaded, not committed. `npm run occt:fetch`
puts them in `cascadia-workers-job/occt/`; without them the worker starts,
warns, and fails every conversion. The container image has them built in.

`CAD_CONVERTER` chooses the converter: `node` (the default, above), `python`
(the Python converter only), `multi` (the built-in converter first, the Python
converter for what is beyond it) or `off`. The app, the jobs worker and the
Python converter each read it, so set it once in `.env`. The Python converter
(pythonocc-core) is an opt-in service:

```bash
CAD_CONVERTER=python npm run cad:worker:dev   # the Python converter, --profile cad-python
```

It is safe to have both running: in every mode each conversion job is consumed
by exactly one of them. [CAD Conversion](../deployment/cad-converter.md) has
the file-size limits, the memory the built-in converter needs, and the detail
of each mode.

---

## Runtime configuration system

Beyond environment variables, Cascadia implements a hybrid **code-first + runtime configuration** architecture. This allows administrators to modify item type behavior (labels, permissions, lifecycle states, relationships) without redeploying the application.

### What can be configured at runtime

| Setting            | Code-defined (default) | Runtime-overridable |
| ------------------ | ---------------------- | ------------------- |
| Database schema    | Yes                    | No                  |
| Zod validation     | Yes                    | No                  |
| React components   | Yes                    | No                  |
| Labels / display   | Yes                    | Yes                 |
| Permissions (CRUD) | Yes                    | Yes                 |
| Lifecycle states   | Yes                    | Yes                 |
| Relationships      | Yes                    | Yes                 |
| Field metadata     | Yes                    | Yes                 |

### How it works

The `ItemTypeRegistry` merges code definitions with runtime overrides stored in the `item_type_configs` database table. Runtime values take precedence over code defaults.

```
Code Definitions (TypeScript)  +  Runtime Configs (Database)
         |                                  |
         +------ ItemTypeRegistry ----------+
                        |
                  Merged Config
              (runtime wins for
               overridable fields)
```

### Database table: `item_type_configs`

| Column        | Type        | Description                                   |
| ------------- | ----------- | --------------------------------------------- |
| `id`          | UUID        | Primary key                                   |
| `item_type`   | VARCHAR(50) | Item type name (unique): Part, Document, etc. |
| `config`      | JSONB       | Runtime override configuration                |
| `version`     | INTEGER     | Optimistic locking version                    |
| `is_active`   | BOOLEAN     | Soft delete flag                              |
| `modified_by` | UUID (FK)   | User who last modified                        |
| `modified_at` | TIMESTAMPTZ | Last modification timestamp                   |

### Config JSON structure

The `config` JSONB column accepts these fields:

```typescript
interface RuntimeItemTypeConfig {
  /** UUID of the lifecycle definition that governs this item type. */
  lifecycleDefinitionId?: string
  /** ChangeOrder only: the workflow each change type runs. */
  lifecyclesByChangeType?: {
    ECO?: string
    ECN?: string
    Deviation?: string
    MCO?: string
    XCO?: string
  }
}
```

That is the whole of it. `label`, `pluralLabel`, `icon`, `states`,
`permissions`, `relationships` and `fieldMetadata` were once accepted and are
not any more — nothing read the last three, `states` came from the lifecycle,
and the labels reached two of the dozen surfaces that show a type's name. A
setting that does not take effect is worse than no setting. Everything but
the lifecycle is code: see `ITEM_TYPE_DEFINITIONS` in
`cascadia-commons/src/items/item-type-definitions.ts`.

### Managing runtime configuration

**Via Admin UI**: Navigate to `/admin/item-types` to view item types and reassign their lifecycles.

**Via API** (requires Admin role):

```bash
# List all configurations
GET /api/v1/admin/item-type-configs

# Get one item type
GET /api/v1/admin/item-type-configs/:itemType

# Create or update
POST /api/v1/admin/item-type-configs
Content-Type: application/json
{ "itemType": "Part", "config": { "lifecycleDefinitionId": "..." } }

# Hot-reload all configs
POST /api/v1/admin/reload-config
```

### Database table: `settings`

General application settings are stored in the `settings` table:

| Column        | Type         | Description                              |
| ------------- | ------------ | ---------------------------------------- |
| `id`          | UUID         | Primary key                              |
| `key`         | VARCHAR(100) | Setting key (unique), e.g., `vault_root` |
| `value`       | TEXT         | Simple text value                        |
| `json_value`  | JSONB        | Complex structured values                |
| `description` | TEXT         | Human-readable description               |
| `modified_by` | UUID (FK)    | User who last modified                   |

The `SettingsService` reads vault configuration from this table, falling back to environment variables when no database setting exists.

### Database table: `ai_settings`

AI provider configuration is stored per-program (or globally when `program_id` is null):

| Column       | Type        | Description                                |
| ------------ | ----------- | ------------------------------------------ |
| `id`         | UUID        | Primary key                                |
| `program_id` | UUID (FK)   | Null = global default; set = per-program   |
| `provider`   | VARCHAR(50) | Provider name: `openai`, `anthropic`, etc. |
| `config`     | JSONB       | Provider config (model, API key, base URL) |
| `enabled`    | BOOLEAN     | Enable/disable AI for this scope           |

### Number sequences

Auto-generated item numbers (e.g., `PN-000001`, `DOC-000001`) are tracked in the `number_sequences` table:

| Column          | Type         | Description                                      |
| --------------- | ------------ | ------------------------------------------------ |
| `id`            | UUID         | Primary key                                      |
| `item_type`     | VARCHAR(50)  | Item type (Part, Document, etc.)                 |
| `scope_key`     | VARCHAR(200) | Scope: global, per-design, per-prefix, or yearly |
| `current_value` | INTEGER      | Last assigned sequence number                    |

---

## Configuration hierarchy

When multiple configuration sources exist, they are resolved in this order (highest priority first):

1. **Environment variables** -- Always win
2. **Database settings** (`settings` table) -- Override defaults
3. **Runtime item type configs** (`item_type_configs`) -- Override code definitions
4. **Code defaults** -- Hardcoded in TypeScript source

---

## Example: minimal `.env` for development

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cascadia
NODE_ENV=development
BASE_URL=http://localhost:3000
```

## Example: production `.env`

```bash
DATABASE_URL=postgresql://cascadia:${DB_PASSWORD}@db.example.com:5432/cascadia?sslmode=require
DATABASE_CA_CERT_PATH=/etc/ssl/certs/db-ca.pem
ENCRYPTION_KEY=${ENCRYPTION_KEY}
NODE_ENV=production
BASE_URL=https://plm.example.com
LOG_LEVEL=info

# S3 vault
VAULT_TYPE=s3
S3_BUCKET=cascadia-vault-prod
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID}
S3_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}

# Background jobs
RABBITMQ_URL=amqp://cascadia:${MQ_PASSWORD}@mq.example.com:5672

# AI
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}

# OAuth
GITHUB_CLIENT_ID=${GITHUB_CLIENT_ID}
GITHUB_CLIENT_SECRET=${GITHUB_CLIENT_SECRET}
```

## Further reading

- [Orchestration configuration reference](../orchestration/configuration.md) -- Docker Compose, Kubernetes, and cloud deployment variables
- [Runtime configuration deep dive](../admin/system-settings.md) -- Full runtime config system documentation with examples
