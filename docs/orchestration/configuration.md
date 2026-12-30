# Configuration Reference

Complete reference for all environment variables used across Cascadia services.

## Configuration Hierarchy

1. **Environment Variables** - Highest priority, set at runtime
2. **`.env` Files** - Loaded on startup (development)
3. **Docker Compose** - Environment section in compose files
4. **Kubernetes** - ConfigMaps and Secrets
5. **Defaults** - Hardcoded fallbacks

## Core App Configuration

### Required Variables

| Variable       | Description                  | Example                               |
| -------------- | ---------------------------- | ------------------------------------- |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://user:pass@host:5432/db` |

There is no session-secret variable: sessions are opaque random tokens stored
hashed in the database, so no signing key exists to configure or rotate.

### Security

| Variable                | Description                                                                                                                                                       | Example                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `ENCRYPTION_KEY`        | AES-256-GCM key for encrypting admin-entered provider API keys at rest - 64 hex chars. When unset, those keys are stored in plaintext (the server logs a warning) | Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DATABASE_CA_CERT_PATH` | Path to CA certificate for database SSL/TLS verification                                                                                                          | `/etc/ssl/certs/db-ca.pem`                                                               |

### Application Settings

| Variable    | Default                 | Description                                                                                                           |
| ----------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`  | `production`            | Environment mode (`development`, `production`, `test`)                                                                |
| `PORT`      | `3000`                  | HTTP port to listen on                                                                                                |
| `BASE_URL`  | `http://localhost:3000` | Public URL of the application. Read only to build the OAuth callback URL (GitHub); everything else is origin-relative |
| `LOG_LEVEL` | `info`                  | Logging verbosity (`debug`, `info`, `warn`, `error`)                                                                  |

### Database Connections

Read by the app and by the Node.js jobs worker, each for its own connections.

| Variable                               | Default | Description                                                                                                                                                        |
| -------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_POOL_MAX`                    | `10`    | The most database connections one process opens. A whole number, at least `2`: a CAD conversion keeps one connection for as long as it runs                        |
| `DATABASE_IDLE_TRANSACTION_TIMEOUT_MS` | `60000` | How long a transaction may wait on the process before PostgreSQL ends it and frees its connection and its locks. `0` sets no limit and leaves the server's own one |

An empty value is the default. Anything that is not such a number stops the
process at start and says which variable to correct.

Size the pool so that every process together stays under the database's
`max_connections`: replicas × `DATABASE_POOL_MAX`, for the app and for the jobs
worker, plus the Python workers and your own tools. Requests that find every
connection in use wait for one, so a larger pool helps only while the database
has capacity to spare.

`?max=` in `DATABASE_URL` still sets the pool size where `DATABASE_POOL_MAX` is
empty. A value there that is not a whole number of at least `2` is reported in
the log and replaced: `2` for `max=1`, the default for anything else.

A transaction the limit ends fails its request with an ordinary error and
changes nothing; the process carries on. The limit is set on each transaction
(`SET LOCAL`), not as a connection parameter, so it works through a pooler such
as PgBouncer.

When the database restarts, requests that were using it fail with an ordinary
error and the processes carry on; there is no need to restart them. Each opens
its connections again as requests ask for them, and tries at least once a
second, so requests are answered within a second or two of the database being
back.

### Feature Modules

Core PLM — programs, designs, parts, documents, files, software, change orders,
issues and tasks — is always on. Four groups of functionality can be switched
off for a deployment:

| Module id             | What it covers                                                                        |
| --------------------- | ------------------------------------------------------------------------------------- |
| `manufacturing`       | Work instructions, work orders, physical parts, tools, manufacturing designs (MBOM)   |
| `requirements`        | Requirements, test plans, test cases, the traceability matrix, coverage, gap analysis |
| `system-architecture` | System elements, interfaces, the architecture diagram, SysML exchange                 |
| `design-engine`       | Collaborative AI design sessions and generative CAD on the part page                  |

| Variable                    | Default | Description                                                    |
| --------------------------- | ------- | -------------------------------------------------------------- |
| `CASCADIA_DISABLED_MODULES` | (none)  | Comma-separated module ids to switch off, e.g. `manufacturing` |

Everything is on unless named. Set the same value on every process of the
deployment — each app replica and the jobs worker — and restart; it is read once
at start, and an unknown id stops the boot rather than being ignored.

`system-architecture` needs `requirements`: it allocates requirements to system
elements. Requirements run without it, but not the reverse — switching
`requirements` off while leaving `system-architecture` on stops the boot, so
name both (`requirements,system-architecture`).

`design-engine` is the one module that needs services of its own: the CAD
generator, FreeCAD, KiCad, firmware and simulation workers, plus an AI provider
key. A deployment that runs none of them should switch it off — otherwise its
screens are offered and the work they queue is never picked up. It requires no
other module: with `requirements` or `manufacturing` off it simply writes no
requirements or work instructions.

**Off means hidden, not removed.** Each module is a package of its own whose
routes are never mounted when it is off, so its API endpoints answer a plain
404; its item types cannot be created (`FEATURE_DISABLED` from the shared
item endpoints), and its navigation, pages and tabs and cards on core
screens are not offered. The tables stay in the schema and are
migrated as usual, and any data created while the module was on is kept:
switching the module back on returns it.

Items of a switched-off module that already exist are left out of design item
lists, the design graph, the digital thread and relationship lists, and
manufacturing designs are left out of the design list when `manufacturing` is
off.
Reports follow the same rule for links: with `system-architecture` off, a
requirement allocated only to a system element reads as not allocated in the
traceability matrix and gap analysis, because the allocation is not shown.
Releases, clones and branch protection still see every item.

History is the exception, on purpose. Commit history (a design's, a program's,
an item's) and the admin event log are audit records, so entries that name a
switched-off module's items — "Requirement REQ-000001 created", say — stay as
they were written. The items they name cannot be opened while the module is off.

The design engine follows the switch: without `manufacturing` it skips the
work instructions stage and asks the user what equipment they have rather
than searching the tool library, and without `requirements` it keeps a session's
requirements as the design brief and creates no Requirement items.

### Security Headers

The application sets baseline security headers on all API responses (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`). CSP and HSTS should be configured at the reverse proxy / ingress layer since they require environment-specific tuning.

The Kubernetes ingress (`docs/orchestration/deployments/kubernetes/ingress.yaml`) includes these automatically. For other deployments, configure your reverse proxy with:

```
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

Adjust `script-src` and `style-src` to remove `'unsafe-inline'` if your deployment supports nonce-based or hash-based CSP.

### Session Cookie

| Variable        | Default | Description                                                                                                                  |
| --------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `COOKIE_SECURE` | unset   | `false` (or `0`) drops the `Secure` flag from the session cookie. Unset, empty or any other value leaves it on in production |

The session cookie is `HttpOnly`, `SameSite=Strict` and, in production, `Secure`, so the browser sends it over HTTPS only. A browser also refuses to _store_ a `Secure` cookie that arrives over plain HTTP from any host but `localhost`. An install served at `http://plm-server` or `http://192.0.2.10:3000` therefore answers sign-in with 200, the browser keeps no cookie, and the next page lands back on the login screen.

Serve it over HTTPS — a reverse proxy that terminates TLS, with `TRUSTED_PROXY_COUNT` set as below. Where that is not an option and the network is trusted, set `COOKIE_SECURE=false`. Never set it on a deployment that is also reachable over HTTPS: the cookie would then travel over any plain-HTTP request to the same host.

`NODE_ENV` is not a substitute. The production server bundle has it compiled in, so setting it on a built image changes nothing, and the cookie stays `Secure`.

The demo compose files set `COOKIE_SECURE=false`, since they serve plain HTTP. The root `docker-compose.yml`, the compose templates under `docs/orchestration/deployments/` and the compose files the installer generates pass it through, empty unless `.env` sets it. The Kubernetes manifests do not list it: their Ingress is the place to terminate TLS. Google sign-in's state and PKCE cookies follow the same setting.

### Reverse Proxy Trust

`TRUSTED_PROXY_COUNT` is how a deployment tells the app that reverse proxies sit in front of it. Two headers depend on it, and a caller can write both, so the app believes them only as far as you declare.

| Variable              | Default | Description                                                                                                          |
| --------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `TRUSTED_PROXY_COUNT` | `0`     | How many reverse proxies are in front of the app. Governs `X-Forwarded-For`, and whether `X-Forwarded-Proto` is read |

Set it to the number of proxies a request genuinely passes through on its way in:

- `0` — nothing in front of the app, or you have not checked. Forwarded headers are ignored entirely: the TCP peer address is the client, and the connection's own scheme is the scheme.
- `1` — one nginx, Caddy, Traefik, ALB or ingress controller terminating for the app.
- `2` — a CDN or WAF in front of that load balancer.

> **Leaving this at `0` behind a proxy fails closed, and behind one that terminates TLS it breaks writes.** Every request resolves to the proxy's own address, so everyone behind it shares one rate-limit bucket and audit rows record the proxy rather than the client. Nobody can forge their way into a private bucket, but one abusive client can spend the shared login budget for everybody. And if the proxy terminates TLS, every browser write is refused as cross-origin, as described below. Set the real depth.

Make sure the value reaches the app. The root `docker-compose.yml`, the templates under `docs/orchestration/deployments/` and everything the installer generates pass `TRUSTED_PROXY_COUNT` to the app container; the demo compose files, which serve `http://localhost` with nothing in front, do not. A manifest of your own must list it too: compose gives a container only the variables its `environment:` names, and a Kubernetes Deployment only its `env:` entries, so a value set in `.env` or a ConfigMap and not listed there changes nothing.

#### Client address (`X-Forwarded-For`)

Rate-limit buckets, `auth_events` rows and API-key activity records are all keyed on the caller's address. `X-Forwarded-For` is a request header, so the caller writes it too — the app therefore believes only as many forwarded hops as you declare.

Entries are counted **from the right**, because each proxy appends the address it saw. With `TRUSTED_PROXY_COUNT=2` and `X-Forwarded-For: 192.0.2.66, 203.0.113.7, 10.0.0.4`, the app reads `203.0.113.7` — the address the outermost trusted proxy observed — and discards `192.0.2.66`, which the caller supplied. A header carrying fewer entries than the declared depth, or whose trusted entry is not an address, falls back to the peer address; it never falls forward to the leftmost, caller-chosen entry.

#### Scheme (`X-Forwarded-Proto`)

A proxy that terminates TLS forwards plain HTTP, so on its own the app concludes it is served from `http://` while the browser is on `https://`. The browser's `Origin` header then looks foreign, and the cross-origin check refuses every cookie-authenticated write: creating a program or saving a part answers 403 `PERMISSION_DENIED`, "Cross-origin request rejected". Sign-in and reads are unaffected, so the deployment looks healthy until its first save.

With `TRUSTED_PROXY_COUNT` above `0`, the app takes the scheme from the proxy's `X-Forwarded-Proto` instead. It uses the rightmost entry, which the nearest proxy wrote, and accepts only `http` or `https`; any other value is ignored. At `0` the header is ignored entirely, because any caller can send one. The CORS grant compares against the same origin as the write check, so a preflight and the write it precedes agree — see [CSRF Protection](../architecture/security.md#csrf-protection).

Listing the deployment's own public origin in `CORS_ALLOWED_ORIGINS` also gets writes through, and used to be the only way to. It is not needed once `TRUSTED_PROXY_COUNT` is set.

#### Proxy requirements

- It must **append** to `X-Forwarded-For`, not replace it. nginx's `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` does; a bare `$remote_addr` does not, and would leave a one-entry header where the app expects the chain.
- `X-Real-IP` alone is not read. A proxy that sets only that header must also be configured to append `X-Forwarded-For`.
- If it terminates TLS, it must set `X-Forwarded-Proto`. Caddy and Traefik do by default; nginx needs `proxy_set_header X-Forwarded-Proto $scheme;`. Behind more than one proxy, the innermost must pass on the scheme the outermost saw: nginx behind a CDN that connects to it over plain HTTP needs `$http_x_forwarded_proto` there rather than `$scheme`.
- It must pass `Host` through unchanged, as nginx does with `proxy_set_header Host $host;` and Caddy and Traefik do by default. The origin's host comes from `Host`; `X-Forwarded-Host` is not read.

### Rate Limiting

Sliding-window limits, held per instance and per resolved client address (above). Multi-instance deployments count independently — this is abuse prevention, not metering.

| Variable                       | Default | Description                                                         |
| ------------------------------ | ------- | ------------------------------------------------------------------- |
| `RATE_LIMIT_ENFORCE`           | unset   | Set to `true` to enforce limits when `NODE_ENV` is not `production` |
| `RATE_LIMIT_LOGIN_PER_MINUTE`  | `10`    | Budget for login and password endpoints                             |
| `RATE_LIMIT_API_PER_MINUTE`    | `1000`  | Budget for every other route that does not opt out                  |
| `RATE_LIMIT_UPLOAD_PER_MINUTE` | `100`   | Budget for file uploads                                             |

Limits are enforced whenever `NODE_ENV=production`, which every containerized deployment and the app's built entrypoints set. `RATE_LIMIT_ENFORCE=true` is for the one case that gate misses: a staging box running the development server that still wants the login budget enforced.

Raise the per-minute budgets for deployments where many users share one egress address — a corporate NAT puts a whole office in one bucket, and a single page load spends several API requests. An unset, unparseable or non-positive value falls back to the default rather than removing the limit.

### Vault Configuration

| Variable                  | Default      | Description                                                                                       |
| ------------------------- | ------------ | ------------------------------------------------------------------------------------------------- |
| `VAULT_TYPE`              | `local`      | Storage backend: `local`, `s3` or `azure`                                                         |
| `VAULT_ROOT`              | `/app/vault` | Local storage directory                                                                           |
| `VAULT_NATIVE_CAD_NAMING` | `preserve`   | `preserve` keeps uploaded filenames; `itemNumber` stores native CAD files as `<itemNumber>.<ext>` |

> **Note:** the app always uses its configured storage backend directly — the
> local root resolves DB setting → `VAULT_ROOT` → `./vault`. There is no
> remote vault service to point it at.

`VAULT_NATIVE_CAD_NAMING=itemNumber` is for PDM-style deployments where CAD
clients expect a native file to be named after its part. It renames native
authoring formats only (SolidWorks, Inventor, DWG/DXF, Creo, NX, CATIA, Solid
Edge, FreeCAD, Fusion, Rhino) — never STEP/IGES and other exchange formats,
meshes, PDFs or images — and applies to uploads and check-ins from the moment
it is set, without renaming files already in the vault. Any other value,
including unset, means `preserve`. See
[Native CAD File Naming](../features/file-vault.md#native-cad-file-naming) for
check-in behaviour, name clashes and filename lookup.

### Jobs Configuration

| Variable       | Default | Description            |
| -------------- | ------- | ---------------------- |
| `RABBITMQ_URL` | -       | AMQP URL for job queue |

### CAD Conversion

| Variable        | Default | Description                                                                                              |
| --------------- | ------- | -------------------------------------------------------------------------------------------------------- |
| `CAD_CONVERTER` | `node`  | Which converter handles STEP/IGES: `node` (jobs worker), `python`, `multi` (Node first) or `off` (`503`) |

Read by the **app**, the **jobs worker** and the **Python CAD converter**, and
all three must be given the same value: the app decides whether a conversion
may be queued at all, the jobs worker whether it handles conversions, and the
Python converter which routing keys it binds. The built-in converter's size,
memory and time limits (`CAD_CONVERT_*`, `OCCT_CONVERT_TIMEOUT_MS`,
`OCCT_MAX_RSS_MB`) are jobs-worker settings; they are listed, with what each
refusal looks like, in
[CAD Conversion](../deployment/cad-converter.md#limits).

### CAD Conversion Output

| Variable                     | Default   | Description                                                                                                       |
| ---------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------- |
| `CAD_DEFAULT_OUTPUT_FORMATS` | `glb,stl` | Mesh formats a CAD conversion stores when its request names none. Comma-separated `glb`, `stl` (case-insensitive) |

Read by the **app**, not by either converter. The app resolves the formats when it
queues a conversion and writes them into the job, so the converter stores
exactly what each job names and a change to the setting never reinterprets jobs
already queued. A caller can still choose per request with `outputFormats` on
`POST /api/v1/files/{fileId}/convert`.

- `glb` is what the web viewer renders, with per-face colours; `stl` is for 3D
  printing, CAM and importing into other tools. Set `glb` alone for a
  deployment that only views models in the browser; keep the default wherever
  anyone downloads STL.
- Unset or blank means `glb,stl`. Any other value must name at least one of
  `glb` and `stl` and nothing else: a typo (`gltf`) or an empty list (`,`)
  stops the app at boot with an error naming the variable.
- Decomposing an assembly (`decompose: true`) always stores STL as well — the
  assembly manifest is keyed by each part's STL file.
- **STL fallback.** A GLB cannot always be made: an IGES source never yields
  one (colour extraction is STEP-only), and a STEP whose GLB step fails or
  times out yields only the STL. When none of the requested formats could be
  stored, the converter stores the STL it already has rather than finish with
  nothing, adds a `warn` entry to the job log saying why, and sets
  `stlFallback: true` in the job result (`storedFormats` lists what was
  stored).

### OAuth Providers (Optional)

GitHub and Google are the implemented providers. Setting a provider's client ID
and secret is what enables it -- there is no separate on/off flag -- and each
callback URL is derived from `BASE_URL` (`{BASE_URL}/api/v1/auth/callback/github`,
`{BASE_URL}/api/v1/auth/callback/google`), so it has no variable of its own.

| Variable                 | Description                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `GITHUB_CLIENT_ID`       | GitHub OAuth app client ID                                                                          |
| `GITHUB_CLIENT_SECRET`   | GitHub OAuth app secret                                                                             |
| `GOOGLE_CLIENT_ID`       | Google OAuth client ID                                                                              |
| `GOOGLE_CLIENT_SECRET`   | Google OAuth client secret                                                                          |
| `GOOGLE_ALLOWED_DOMAINS` | Comma-separated Google Workspace domains allowed to sign in. Unset admits any Google account.       |
| `OAUTH_SIGNUP_PROVIDERS` | Providers whose first sign-in creates an account: `github`, `google`, comma-separated. Unset: none. |

`GOOGLE_ALLOWED_DOMAINS` is matched against the `hd` claim Google asserts for the
account, so personal accounts and consumer aliases at an allowed domain are refused.
A provider signs in the people who already have an account: the one it signed
in before, or one an administrator made under the verified email address the
provider reports, exactly as it is written there. Anybody else is sent back to
the login page. `OAUTH_SIGNUP_PROVIDERS` changes that for the providers it
names: a first sign-in through one of them creates an account with the User
role. Naming `github` gives an account to anyone with a GitHub account, so do
it only where everybody who can reach the login page may come in; name `google`
together with `GOOGLE_ALLOWED_DOMAINS`.

Signing in with Azure AD is a roadmap item, not configuration: the `AZURE_*`
variables below belong to the file vault.

### Connected Apps

Lets people use Cascadia from Claude by signing in, with no API key. See
[Signing in from Claude](../features/mcp.md#signing-in-from-claude) for how it
works.

| Variable              | Default     | Description                                                                                                            |
| --------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| `CONNECTED_APP_HOSTS` | `claude.ai` | Comma-separated sites whose apps may ask people to sign in. Unset or empty means the default; `off` turns sign-in off. |

It is on by default, because a connection can do no more than an API key anyone
may already create for themselves. Removing a site, or `off`, also stops the
connections it already has, as soon as the app restarts with the new value.

The deployment needs:

- **An address Claude can reach.** claude.ai connects from Anthropic's servers,
  so it needs a public address with HTTPS on port 443. Claude Code connects from
  the person's own computer, so an address on their network is enough.
- **The right public address.** Cascadia tells Claude where to sign in, using
  the address the request came to. Behind a proxy that terminates TLS, set
  `TRUSTED_PROXY_COUNT` ([Reverse Proxy Trust](#reverse-proxy-trust)); without
  it Cascadia hands out `http://` addresses and the sign-in fails.
- **`/.well-known/oauth-*` passed to the app**, not answered by the proxy.
- **Outbound HTTPS to the listed sites**, to read what an app publishes about
  itself when somebody connects it.

---

## Vault Storage Configuration

The file vault runs inside the Core App — there is no standalone vault
service. `VAULT_TYPE=local` (the default) stores files under `VAULT_ROOT`.
For S3-compatible storage:

```bash
VAULT_TYPE=s3
S3_BUCKET=cascadia-vault
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
S3_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
S3_ENDPOINT=                        # Leave empty for AWS, set for MinIO
S3_FORCE_PATH_STYLE=false           # Set true for MinIO
```

For Azure Blob Storage:

```bash
VAULT_TYPE=azure
AZURE_STORAGE_CONTAINER=cascadia-vault   # Must already exist
AZURE_STORAGE_ACCOUNT=mystorageaccount   # Signs in with the managed identity
# ...or, instead of the account name:
# AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net
```

| Variable                          | Description                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| `AZURE_STORAGE_CONTAINER`         | Container name (required)                                                           |
| `AZURE_STORAGE_ACCOUNT`           | Account to reach with the identity the process runs as                              |
| `AZURE_STORAGE_ENDPOINT`          | Blob endpoint in place of the account name, for sovereign clouds and custom domains |
| `AZURE_STORAGE_CONNECTION_STRING` | Account and key in one; wins over the two above                                     |
| `AZURE_STORAGE_KEY_PREFIX`        | Optional prefix for all blob names                                                  |
| `AZURE_CLIENT_ID`                 | Which managed identity to use when a host has several, or a service principal's ID  |
| `AZURE_TENANT_ID`                 | Tenant of the service principal                                                     |
| `AZURE_CLIENT_SECRET`             | Secret of the service principal                                                     |

The identity needs the **Storage Blob Data Contributor** role on the container.
See [Azure Blob Storage](../features/file-vault.md#azure-blob-storage).

The app and the jobs worker must be given the same vault settings. The Python
workers (the design engine's, and the legacy CAD converter) work only with
`VAULT_TYPE=local`.

---

## Jobs Server Configuration

### Required Variables

| Variable       | Description                  |
| -------------- | ---------------------------- |
| `DATABASE_URL` | PostgreSQL connection string |
| `RABBITMQ_URL` | AMQP connection string       |

### Worker Settings

| Variable                      | Default  | Description                                                         |
| ----------------------------- | -------- | ------------------------------------------------------------------- |
| `WORKER_CONCURRENCY`          | `5`      | Max concurrent jobs per worker                                      |
| `JOB_TYPES`                   | `*`      | Job types to process (comma-separated or `*`)                       |
| `JOB_TIMEOUT`                 | `300000` | Default job timeout (ms)                                            |
| `MAX_RETRIES`                 | `3`      | Default retry attempts                                              |
| `WORKER_CLAIM_RETRY_DELAY_MS` | `5000`   | Pause before requeueing a delivery whose claim hit a database error |
| `DLQ_CHECK_MS`                | `30000`  | How often the dead-letter queue's depth is read for `/health`       |
| `DLQ_WARN_DEPTH`              | `100`    | Depth at which the worker warns that the DLQ needs draining         |

### Domain Event Consumers

The event log's consumers: the RabbitMQ relay, the webhook dispatcher, core's
release follow-ups (work-instruction change alerts, superseded-revision
watermarks), and anything a module registers. Each owns a cursor, so one falling behind or parking
never holds up another.

| Variable                          | Default | Description                                                                                                              |
| --------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------ |
| `EVENT_POLL_INTERVAL_MS`          | `2000`  | How often a poller looks for new events                                                                                  |
| `EVENT_CONSUMER_PARK_AFTER`       | `10`    | Consecutive handler failures after which a consumer parks until an admin acts                                            |
| `EVENT_CONSUMERS_IN_APP`          | `true`  | Whether the app server polls consumers itself, as well as the jobs worker                                                |
| `EVENT_RETENTION_DAYS`            | `90`    | Days of event history kept, and how long a consumer may stay parked before it is abandoned; zero or less retains forever |
| `WEBHOOK_PUMP_INTERVAL_MS`        | `5000`  | How often the delivery pump looks for pending webhook deliveries                                                         |
| `WEBHOOK_DELIVERY_RETENTION_DAYS` | `30`    | Days of webhook delivery history kept; a live subscription's pending rows are never pruned                               |

`EVENT_CONSUMERS_IN_APP` defaults on so that a single-server install with no
jobs worker still drains its consumers — the alternative failure is silent, and
looks exactly like the feature not existing. Set it to `false` where a worker is
deployed and you want a single poller; running both is safe regardless, because
a consumer's cursor row is claimed `FOR UPDATE SKIP LOCKED` and the second
poller simply finds it taken.

**Webhooks need the jobs worker, whatever this says.** The dispatcher and the
delivery pump run only there, so an instance with no worker accepts webhook
subscriptions and delivers nothing; the webhooks page warns when it can see no
worker running the dispatcher.

**Retention deletes conservatively, and that is deliberate.** An event goes only
when it is older than `EVENT_RETENTION_DAYS` _and_ every consumer has already
passed it — including a parked one, and including an orphan cursor for a consumer
no process currently registers, because a pruning process can only see its own
registry and another process in the fleet may still hold that consumer. The
consequence is that one consumer stuck forever would pin the log's growth
forever, so a consumer parked past a give-up horizon is excluded from the floor
and marked **abandoned**: its backlog is forfeit, it must be re-registered, and
the exclusion is reported by the prune job and shown on the admin panel rather
than happening silently. To drop a cursor deliberately — a consumer from a
module the build no longer includes, say — use
`DELETE /api/v1/events/consumers/:id`, which abandons that backlog on purpose.

**`ENCRYPTION_KEY` must reach the jobs worker, not only the app tier.** It is
the key webhook deliveries are signed with, and before this wave it was
declared on the app service alone — so every containerised deployment would
have run the delivery pump with no key. The pump **refuses to start** when at
least one enabled subscription has a signing secret and the key is unset,
naming the variable: loud once at boot rather than quietly per delivery,
because the alternative failure is a customer discovering that their signature
verification has been passing against nothing. Both tiers must be given the
_same_ value.

**One topology must set it to `false`:** a platform that throttles CPU outside a
request — scale-to-zero or request-scoped runtimes — does not reliably schedule
an interval timer between requests, so the app process cannot be depended on to
poll at all. Keep the jobs worker there.

### Specialized Workers

```bash
# General worker
JOB_TYPES=reports,notifications,cleanup,integration

# CAD conversion worker (dedicated hardware)
JOB_TYPES=conversion.cad
WORKER_CONCURRENCY=2

# Office conversion worker
JOB_TYPES=conversion.office
WORKER_CONCURRENCY=10
```

### Email Configuration (for notifications)

| Variable      | Required | Default                  | Description                          |
| ------------- | -------- | ------------------------ | ------------------------------------ |
| `SMTP_HOST`   | Yes\*    | -                        | SMTP server hostname                 |
| `SMTP_PORT`   | No       | `587`                    | SMTP port (587 for TLS, 465 for SSL) |
| `SMTP_USER`   | If auth  | -                        | SMTP username                        |
| `SMTP_PASS`   | If auth  | -                        | SMTP password                        |
| `SMTP_FROM`   | No       | `noreply@cascadia.local` | From address for emails              |
| `SMTP_SECURE` | No       | `false`                  | Use SSL (true for port 465)          |

\*Required when processing notification jobs. In development, emails are logged to console.

```bash
# Example: Gmail
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=notifications@yourcompany.com

# Example: Amazon SES
SMTP_HOST=email-smtp.us-east-1.amazonaws.com
SMTP_PORT=587
SMTP_USER=AKIAIOSFODNN7EXAMPLE
SMTP_PASS=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
SMTP_FROM=plm@yourcompany.com
```

### File Access

Workers read and write vault files through the shared storage backend — a
vault directory both containers mount, S3, or Azure Blob Storage. Give the jobs
worker the same `VAULT_TYPE` and storage variables as the app. For S3:

```bash
VAULT_TYPE=s3
S3_BUCKET=cascadia-vault
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
```

---

## CAD Worker Timeout Enforcement

The Python CAD workers (`cad-converter`, `cad-generator`, `freecad-runner`) enforce
`JOB_TIMEOUT` themselves, in two stages. A pythonocc or CadQuery call that wedges inside
native code cannot be interrupted — a Python thread cannot be killed, and one
parked in a C extension never reaches the interpreter to be asked to stop — so
the deadline is enforced from the outside.

At the deadline the worker marks the job failed through the same guarded
update any other failure uses: the row leaves 'running' and rejoins the
ordinary attempts ledger, parking for retry or failing terminally. If the job's
thread is **still** alive `POISON_EXIT_GRACE_MS` after that, the slot is not
coming back, so the worker logs a critical line and exits with status 1 and the
container restart policy reclaims it. Jobs that were still running in that
process are left 'running' and recovered by the app's stale-running sweep
(`JOB_STALE_RUNNING_GRACE_MS`).

The grace window is what makes the second stage safe: a conversion that merely
overran its deadline and then finished costs only its own row, never the other
jobs sharing the process.

| Variable               | Default                               | Description                                                                |
| ---------------------- | ------------------------------------- | -------------------------------------------------------------------------- |
| `JOB_TIMEOUT`          | `600000` converter, `60000` generator | How long a single job may run, in milliseconds                             |
| `POISON_EXIT_GRACE_MS` | `60000`                               | Extra time a timed-out job's thread gets before the worker restarts itself |
| `EXIT_ON_HUNG_JOB`     | `true`                                | Kill switch for that restart; the timeout is still recorded when off       |

Raise `JOB_TIMEOUT` for deployments whose STEP files legitimately take longer
than the default. Nothing distinguishes "slow" from "hung", so a timeout that is
too low now burns a job's retry attempts rather than being ignored, as it was
before enforcement existed.

Set `EXIT_ON_HUNG_JOB=false` to keep a wedged container alive for debugging.
Timed-out jobs are still failed and retried; the worker simply keeps the lost
concurrency slot until someone restarts it by hand.

---

## Dead-Letter Queue

Every worker queue is declared with `x-dead-letter-exchange: jobs.dlx`, a
fanout bound to one durable queue, `jobs.dead-letter`. A message lands there
when a worker rejects it without requeue, which happens in exactly one case:
the body does not parse as a job message. Both the Node worker and the Python
CAD workers answer that input the same way, because a body no amount of
retrying can fix must not be acknowledged into oblivion either.

A message whose type this worker has no handler for is **not** dead-lettered —
it is acknowledged, on the assumption another fleet will take it. So the
dead-letter queue is small in a healthy deployment and grows only when
something is producing messages the workers cannot read.

Nothing consumes it. It is a holding area for messages that need a human, and
it has no bound of its own.

### Monitoring

The Node jobs worker reports the depth on its health endpoint:

```bash
curl -s localhost:3002/health
# {"status":"healthy","activeJobs":0,"dlqDepth":0,"timestamp":"..."}
```

`dlqDepth` is `null` when the broker could not be asked — read that as
unknown, never as zero. It is deliberately not part of the health verdict: a
backlog of unreadable messages means the workers are behaving correctly, and
letting it turn the endpoint red would have an orchestrator restart the whole
fleet over a queue only a person can drain.

The worker also logs a warning the first time the depth goes above
`DLQ_WARN_DEPTH` (default 100), and an informational line when it comes back
down. That warning fires on the crossing rather than on every check: the depth
is read every `DLQ_CHECK_MS` (default 30s) for as long as the worker runs, and
a standing condition must not produce a standing stream of log lines.

### Inspecting and draining

The management UI (`http://<broker>:15672`, Queues → `jobs.dead-letter`) shows
the depth and lets you read individual messages. From a shell on the broker:

```bash
# Peek at the oldest messages, leaving them where they are
rabbitmqadmin get queue=jobs.dead-letter count=10 ackmode=ack_requeue_true

# Once the cause is understood and the messages are worthless, empty it
rabbitmqctl purge_queue jobs.dead-letter
```

Each body is the JSON job message the producer published, so its `jobId` ties
it back to a row in `jobs`. Dead-lettering never moves that row: the job holds
whatever status the database last recorded, and the queued-staleness and
stale-running sweeps are what eventually resolve it.

### Bounding it

Bounds on this queue are an **operator policy**, which the broker applies to
the queue as it already exists:

```bash
rabbitmqctl set_policy dlq-bounds '^jobs\.dead-letter$' \
  '{"max-length":10000,"overflow":"drop-head","message-ttl":1209600000}' \
  --apply-to queues
```

That caps the queue at 10,000 messages, dropping the oldest past the cap, and
expires anything older than 14 days. Tune both to what the broker's disk can
carry and how long you would realistically want to inspect a poison message.

**Those bounds cannot be moved into the queue declaration.** `x-max-length`
and `x-message-ttl` are queue _arguments_, and a declaration whose arguments
differ from those of an existing durable queue is refused with 406
`PRECONDITION_FAILED`. Every deployed broker already has `jobs.dead-letter`
declared with no arguments, and the app server, the Node worker and the Python
CAD workers all declare it on connect — so adding arguments in code would stop
every upgraded process from connecting until an operator deleted the queue by
hand. A policy needs no redeclaration, which is why it is the supported way to
put a limit on this queue.

---

## PostgreSQL Configuration

When running PostgreSQL in Docker.

| Variable            | Default                           | Description                                                                  |
| ------------------- | --------------------------------- | ---------------------------------------------------------------------------- |
| `POSTGRES_DB`       | `cascadia`                        | Database name                                                                |
| `POSTGRES_USER`     | `postgres`                        | Database user                                                                |
| `POSTGRES_PASSWORD` | — (required)                      | No compose default — the stack refuses to start without it                   |
| `POSTGRES_BIND`     | `127.0.0.1`                       | Host bind address for the port mapping; set `0.0.0.0` to expose deliberately |
| `PGDATA`            | `/var/lib/postgresql/data/pgdata` | Data directory                                                               |

---

## RabbitMQ Configuration

When running RabbitMQ in Docker.

| Variable            | Default     | Description                                                                         |
| ------------------- | ----------- | ----------------------------------------------------------------------------------- |
| `RABBITMQ_USER`     | `cascadia`  | Management user (compose maps it to `RABBITMQ_DEFAULT_USER`)                        |
| `RABBITMQ_PASSWORD` | `cascadia`  | Management password — change it for any shared deployment                           |
| `RABBITMQ_VHOST`    | `/`         | Default virtual host                                                                |
| `RABBITMQ_BIND`     | `127.0.0.1` | Host bind for the AMQP and management-UI ports; loopback keeps them off the network |

Connection string format:

```
amqp://user:password@host:5672/vhost
```

---

## MinIO Configuration

When running MinIO for S3-compatible storage.

| Variable              | Default | Description               |
| --------------------- | ------- | ------------------------- |
| `MINIO_ROOT_USER`     | -       | Admin username            |
| `MINIO_ROOT_PASSWORD` | -       | Admin password (8+ chars) |
| `MINIO_BROWSER`       | `on`    | Enable web console        |

---

## Environment File Examples

### Development (`.env`)

```bash
# Database
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cascadia

# Application
NODE_ENV=development
BASE_URL=http://localhost:3000
LOG_LEVEL=debug

# Vault (local storage)
VAULT_TYPE=local
VAULT_ROOT=./vault-storage
```

### Docker Compose (`.env.docker`)

```bash
# Database
POSTGRES_DB=cascadia
POSTGRES_USER=postgres
POSTGRES_PASSWORD=change-this-password
POSTGRES_PORT=5432

# Application
APP_PORT=3000
NODE_ENV=production
BASE_URL=http://localhost:3000

# Vault (local storage)
VAULT_TYPE=local
VAULT_ROOT=/app/vault

# Tools (optional)
PGADMIN_EMAIL=admin@example.com
PGADMIN_PASSWORD=admin
PGADMIN_PORT=5050
```

### Production (Example)

```bash
# Database (managed)
DATABASE_URL=postgresql://cascadia:${DB_PASSWORD}@db.example.com:5432/cascadia?sslmode=require

# Application
NODE_ENV=production
BASE_URL=https://plm.example.com
LOG_LEVEL=info

# Vault (S3)
VAULT_TYPE=s3
S3_BUCKET=cascadia-vault-prod
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=${AWS_ACCESS_KEY}
S3_SECRET_ACCESS_KEY=${AWS_SECRET_KEY}

# Jobs
RABBITMQ_URL=amqp://cascadia:${MQ_PASSWORD}@mq.example.com:5672

# OAuth
GITHUB_CLIENT_ID=${GITHUB_CLIENT_ID}
GITHUB_CLIENT_SECRET=${GITHUB_CLIENT_SECRET}
```

### Kubernetes ConfigMap

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: cascadia-config
data:
  NODE_ENV: 'production'
  BASE_URL: 'https://plm.example.com'
  LOG_LEVEL: 'info'
```

### Kubernetes Secret

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cascadia-secrets
type: Opaque
stringData:
  DATABASE_URL: 'postgresql://...'
  RABBITMQ_URL: 'amqp://...'
```

---

## Validation

### Required Variable Checks

On startup, services validate required variables:

```typescript
const required = ['DATABASE_URL']
const missing = required.filter((key) => !process.env[key])

if (missing.length > 0) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`)
  process.exit(1)
}
```

### Connection Testing

Services test connections on startup:

```typescript
// Database
await db.execute(sql`SELECT 1`)

// RabbitMQ (if configured)
if (process.env.RABBITMQ_URL) {
  await rabbitmq.connect()
}
```

---

## Secrets Management

### Development

Use `.env` files (never commit to git):

```bash
# Add to .gitignore
.env
.env.local
.env.*.local
```

### Docker Compose

Use Docker secrets for sensitive values:

```yaml
secrets:
  db_password:
    file: ./secrets/db_password.txt

services:
  app:
    secrets:
      - db_password
    environment:
      DATABASE_URL: postgresql://postgres:$(cat /run/secrets/db_password)@postgres:5432/cascadia
```

### Kubernetes

Use Kubernetes Secrets:

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cascadia-secrets
type: Opaque
data:
  database-url: cG9zdGdyZXNxbDovLy4uLg== # base64 encoded
```

### Cloud Providers

- **AWS**: Secrets Manager or Parameter Store
- **GCP**: Secret Manager
- **Azure**: Key Vault

Integration example (AWS):

```typescript
import { SecretsManager } from '@aws-sdk/client-secrets-manager'

const secrets = new SecretsManager({ region: 'us-east-1' })
const { SecretString } = await secrets.getSecretValue({
  SecretId: 'cascadia/prod',
})
const config = JSON.parse(SecretString)

process.env.DATABASE_URL = config.DATABASE_URL
```
