# Upgrading Cascadia

How to move a running instance between released versions. This page exists
as of v0.5.0 — the first release that ships migration files.

## The two schema paths

| Path           | Command              | For                                                                 |
| -------------- | -------------------- | ------------------------------------------------------------------- |
| **Migrations** | `npm run db:migrate` | Released installs, from v0.5.0 on. The upgrade path.                |
| **Push**       | `npm run db:push`    | Development, CI, and the throwaway demo stack. Not an upgrade path. |

`db:push` diffs the live database against the code and applies the
difference directly — fine for ephemeral databases, but it writes no
history and cannot be reviewed. Released versions ship migration files
under `cascadia-app/drizzle/`, and `db:migrate` applies exactly the
committed, reviewed SQL in order, recording each file in the journal
(`drizzle.__drizzle_migrations`).

CI enforces that the schema and the committed migrations never drift, in
both directions. A schema change that would let `drizzle-kit generate` mint
a new file fails the build until the migration is committed alongside it —
and `npm run db:check-migrations` applies the committed migrations to one
database, pushes the declared schema to another, and fails if the two differ.
Applying without throwing is not the same as arriving at the right schema: a
migration that dropped a statement, or that predates a rename the schema
already has, produces a database that is fine in dev (pushed) and wrong on a
real install (migrated).

Both of those run against empty databases, which is the one place a
data-dependent migration cannot be judged: a backfill `UPDATE` matches
nothing, a dedup `DELETE` removes nothing, and a guard written to abort on
corrupt history has nothing to abort on. `npm run db:check-backfills`
covers that case. For each migration whose outcome depends on rows it
stages the journal to the tag before it, seeds the shape of data that tag's
SQL exists to handle, applies just that one file, and asserts what it did —
including the migrations that are supposed to fail, which must abort with
the documented SQLSTATE and leave the database exactly where it was. A
migration with no DDL at all is applied a second time and asserted again,
because that is what happens to it on a database `db:baseline` placed: the
schema cannot show it has run, so the stamp stops before it. It runs in
the Migrations Apply job against its own scratch database.

"Depends on rows" is two families. The writes — `UPDATE`, `DELETE`,
`INSERT` — are the obvious one. The other is DDL Postgres validates against
every existing row before it will commit: `ADD CONSTRAINT`, `SET NOT NULL`,
a `NOT NULL` column added with no default, a column whose type changes, and
`CREATE UNIQUE INDEX`. Those are the statements that abort an upgrade
rather than silently doing nothing, and an empty database judges them no
better than it judges a backfill. Validating DDL against a table the same
migration just created does not count — there, "the rows already present"
is the empty set by construction, which is what keeps the baselines out.

**A new migration in either family has to ship a scenario.** The check
scans every journal entry and fails when one has none registered, so add
the seed-and-assert block to `scripts/check-migration-backfills.mjs` in the
same commit as the migration. Locally:
`createdb -U postgres cascadia_migrate_backfills`, then
`BACKFILL_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cascadia_migrate_backfills npm run db:check-backfills`.

Empty databases hide one more thing: they are the one state in which
`db:baseline` never runs, so nothing judged the upgrade path for the pre-0.5
installs it exists to rescue. `npm run db:check-baseline` covers that. For
every prefix of the journal it builds a database at exactly that migration,
baselines it, migrates it, and requires the result to equal what
`db:migrate` builds from empty — plus the refusals, so a check that only
proved the happy path cannot let this regress into stamping whatever it was
handed. It runs in the Migrations Apply job against its own scratch
database. Running it for every prefix is also what keeps the placement
honest as migrations accumulate: a new migration `db:baseline` could not
tell apart from the one before it would stamp one row short and fail here
— unless it changes no schema at all, in which case stopping one row short
and leaving it for `db:migrate` is the honest answer, and the check expects
exactly that.

If a statement genuinely cannot behave differently against rows — a
constraint the database already enforced under another name, say — record
the argument in that script's `CANNOT_ABORT` list rather than narrowing its
classifier. Narrowing it is how the writes-only version of this check came
to wave a constraint-validating migration through with no scenario at all;
an entry naming a statement that no longer qualifies fails the run, so the
list cannot silently outlive what it was arguing about.

## Fresh installs (v0.5.0 or later)

Nothing special: run `npm run db:migrate` against an empty database. It
applies the baseline and every later migration, journal included. Then seed
(`npm run db:seed`).

## Upgrading to v0.6.0 — the event log

v0.6.0 adds the domain event log and the extensibility layer. The schema change
is **additive and safe on a populated database**: new tables (`domain_events`,
`event_consumers`, `webhook_subscriptions`, `webhook_deliveries`), one
sequence, and one deferred
constraint trigger. Nothing existing is altered or backfilled, so
`npm run db:migrate` needs no downtime window beyond its own runtime.

Three things worth knowing:

**The sequencing trigger is not something drizzle-kit can express**, so it ships
in the migration _and_ every emitting or consuming process ensures it at boot,
both idempotent. A database provisioned with `db:push` rather than the committed
migrations therefore has no trigger until the app or worker next starts — it will
pick it up on first boot. Until it does, events are written with a null `seq` and
no consumer sees them. `db:check-migrations` asserts the trigger's presence in
CI, so a missing one in production means the database was provisioned by
something other than `db:migrate`.

**Registering the new job handler changes the worker's derived queue name.** The
worker's durable queue is derived from the routing keys it handles, and
`maintenance.events.prune` is new — so the old queue survives, still bound to the
exchange, accumulating messages nobody consumes. **Delete the orphaned queue**
after the upgrade, from the RabbitMQ management UI or `rabbitmqctl`. Deployments
that would rather not deal with this again should pin `WORKER_QUEUE_NAME`.

**`ENCRYPTION_KEY` must now also reach the jobs worker**, with the same value the
app tier uses, if you intend to use signed webhooks — the worker is where
deliveries are signed. The delivery pump refuses to start, naming the variable,
rather than sending unsigned. See
[SECURITY.md](../../SECURITY.md#secrets-at-rest).

New tables grow: see
[Operating event consumers](../admin/event-consumers.md#retention) for
`EVENT_RETENTION_DAYS` and `WEBHOOK_DELIVERY_RETENTION_DAYS`, both pruned by the
maintenance sweep.

## Upgrading to v0.7.0 — verification integrity

v0.7.0's migration touches rows, so read this before running it on a populated
database. `npm run db:migrate` applies it in one transaction and needs no
downtime window beyond its own runtime, but three of its effects are visible:

**Every requirement's `verification_status` is recomputed** from the latest
execution of each test case that verifies it — any failed makes it `Failed`,
every one passed `Passed`, any run at all `InProgress`, otherwise `NotStarted`
— and from now on it is derived: the field is ignored on update. A status
someone set by hand changes to what the tests say. `Waived` is kept, and gets a
waiver record whose note says it predates the derivation.

**The default TestCase lifecycle collapses to Draft / Active / Obsolete.** A
test case sitting in `NotRun`, `Passed`, `Failed` or `Blocked` moves to
`Active`, and a result recorded only as a state is copied into its
`execution_status` where none was recorded. The definition is rewritten only
while it is still at the shipped version; one an administrator has edited is
left alone, together with its test cases, and wants the same collapse by hand
afterwards.

**`test_cases.test_plan_id` becomes `test_plan_master_id`** (the plan's
`items.master_id`, so plan membership survives a plan revision), and the unused
`requirements.allocated_design_id` is dropped. Neither column was accepted by
any API; `testPlanId` on the wire is unchanged.

`npm run db:check-backfills` replays each of these against seeded rows — see
[Preflight the data-dependent migrations](#preflight-the-data-dependent-migrations).

Three more changes are operational rather than schema:

**Imports and item batch-create now run on the jobs worker.** The four
`POST /api/v1/import/*` routes and `POST /api/v1/items/batch-create` queue
their work as background jobs and answer `202` with a job id, which is what
lifts their 500-row and 100-item caps. An install therefore needs RabbitMQ
and the Node.js jobs worker for import to work at all: without the queue
these routes answer `503`, and without a worker their jobs wait in `queued`.
An API client or script that called them must change to poll
`GET /api/v1/jobs/{id}` and read the completed job's `result`, which is the
body these routes used to return — see
[How an import runs](../api/import.md#how-an-import-runs).

**CAD conversion moves into the jobs worker.** STEP and IGES files are now
converted by an OCCT WebAssembly converter inside the Node.js jobs worker, and
the Python `cad-converter` service is opt-in. Three things follow:

- The jobs worker now needs what the converter had: the vault (the same volume
  or object-storage settings as the app) and memory — a conversion peaks
  between one and three gigabytes, and a worker without that much free refuses
  the file with a message saying so rather than being OOM-killed. A jobs
  worker sized for notifications and reports wants its memory limit raised
  before it takes conversions.
- The old converter keeps running until it is removed. `docker compose up -d`
  does not stop a container whose service has moved behind a profile, and the
  converter's durable `cad-worker` queue stays bound either way. Stop and
  remove the container and delete that queue — or keep the Python converter on
  purpose, by setting `CAD_CONVERTER=python` on the app, the jobs worker and
  the converter and starting it with `--profile cad-python`.
- A source checkout that runs the worker with `npm run jobs:worker:dev` needs
  the converter's assets, which are not in the repository: `npm run occt:fetch`.
- The quickstart demo (`docker-compose.demo.yml`) no longer has a Python
  converter. A demo stack started from an earlier copy of the file keeps its
  `cascadia-demo-cad-converter` container until you start the new file with
  `--remove-orphans`.
- The reference manifests under `docs/orchestration/deployments/` changed to
  match: the Kubernetes jobs deployment's memory limit is `5Gi` (it was `1Gi`,
  under which no file converts), and it and the distributed jobs compose now
  give the worker the vault settings the app has. If you deployed from a copy
  of those files, carry the changes over.

[CAD Conversion](./cad-converter.md) has the modes, the limits and what each
kind of failure does.

**The worker's derived queue name changes again**, because the jobs worker
now handles more job types: the five import ones (`import.parts`,
`import.documents`, `import.requirements`, `import.issues`,
`items.batch-create`) and CAD conversion. As in v0.6.0, the old queue
survives, still bound and accumulating messages nobody consumes: **delete it
after the upgrade**, or pin `WORKER_QUEUE_NAME`. The same holds for any later
change of `CAD_CONVERTER`, since the mode decides whether the worker handles
conversions.

## Upgrading to v0.7.0 — programs, change orders and connections

v0.7.0 also closes the ways in which work could cross from one program into
another, or reach released content without a change order. This part changes no
table and brings no migration.

**Replace the app and the jobs worker together, and restart both.** Imports,
batch creates and design clones are written by the worker, by the same rules as
the app's own requests. An app or a worker of the older version that is left
running, as in a rolling upgrade, goes on accepting what the new one refuses.

**Some requests that used to succeed are now refused**, most of them with `403`.
Look through this list if you have scripts, CAD tools, narrow API keys or roles
of your own. For most rows the way out is the missing permission on the role or
the key, or the membership in the program. The first three are about the item
and not about rights: no permission helps there.

| What                                                                                                  | Needs now                                                                                                                    |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Saving or uploading to a draft after checking it out on a change order                                | The id the checkout answered with (`currentItemId`), not the one it was asked with                                           |
| Changing an item on main that an open change order has a version of                                   | The change is made on that change order                                                                                      |
| Writing CAD properties back (`sync-properties`)                                                       | On a protected main or a change order, a checkout by the caller (`403`, `409`; `423` if a colleague holds it)                |
| Naming an item, a design or a change order in a request, wherever it is named                         | Access to its program                                                                                                        |
| Every write under `/api/v1/designs` with an API key                                                   | The matching scope on the key: `designs:create`, `designs:update` or `designs:delete`, and `parts:update` for the structure  |
| Renaming or deleting a program, or changing its members, with an API key                              | The scope on the key: `programs:update`, `programs:delete`, and `programs:manage` for members                                |
| Locking or archiving a branch, deleting a tag, deleting a workspace or an item in it, with an API key | `designs:update` on the key; also for converting or merging a workspace with `deleteWorkspace`                               |
| Starting, changing, forking or running a design-engine session with an API key                        | `parts:create` on the key                                                                                                    |
| Asking the assistant (`/api/v1/ai/chat`) with an API key                                              | Its tools read and write only what the key's scope names                                                                     |
| Regenerating CAD on a design-engine session that has been materialized                                | `parts:update`, of the role and of a key                                                                                     |
| Changing or deleting markup on a file                                                                 | The annotation's own file in the path; another file's id answers `404`                                                       |
| Moving a design to another program                                                                    | Managing designs (`canManageDesigns`) in both programs, or cross-program authority                                           |
| Putting a design that is in no program into one                                                       | Being the person who made it and managing designs in that program, or an administrator; for a library, an administrator      |
| Taking a design out of its program, or deleting a program that still holds designs                    | `system:manage`                                                                                                              |
| Submitting, approving, releasing, cancelling or deleting a change order                               | Access to every design it changes, not only to one                                                                           |
| Checking an item out or in, a rebase, a pull from main                                                | The role permission to update that type of item                                                                              |
| Starting a workspace or a branch, tagging a design that is in no program                              | The right to change that design; for a change order's branch also `change_orders:update`                                     |
| Copying parts into a design, cross-design references, the design's list of top-level parts            | `parts:update`, `parts:create` where a part is copied and, once the design has released items, a change order or a workspace |
| Importing lines under a released assembly without a change order                                      | An Administrator who sends `bypassBranchProtection`                                                                          |
| Materializing a design-engine session; generating or converting CAD for a part                        | The permissions and program rights that creating or updating the same items by hand needs                                    |

**Signing in with GitHub or Google no longer creates accounts.** If you have set
`GITHUB_CLIENT_ID` or `GOOGLE_CLIENT_ID`, a first sign-in used to make an
account with the User role for whoever the provider vouched for. Now a provider
signs in only the people who already have an account, and anybody else is sent
back to the login page. Nobody who has signed in before is affected. For a new
colleague, create the user first, under the email address their GitHub or Google
account reports, exactly as it is written there. To keep the old behaviour for a
provider, name it in `OAUTH_SIGNUP_PROVIDERS` — and for Google set
`GOOGLE_ALLOWED_DOMAINS` as well, or any Google account gets in. See
[OAuth Providers](../orchestration/configuration.md#oauth-providers-optional).

While a provider was creating accounts, anyone it vouched for could have signed
in. **Look through the users list** (System → Users, `/users`) for accounts nobody
here made, and deactivate them; a deactivated account cannot sign in by either
route.

**Check what the older version may have left behind.**
`scripts/upgrade/v0.7.0-damage-check.sql` reads the database and reports what
the problems closed here look like when they have happened: items of one
program on a change order of another, lines added to a released revision
without a change order, lines a release changed although nobody had, cloned
designs that differ from their source. It runs in one read-only transaction, so
it changes nothing and can run while people work; the file's first lines say
how. Each check says what a row means, what to do about it, and when it is
nothing. An empty report is the expected result on an installation where
everybody with an account is trusted.

A change order begun before the upgrade may hold an item of another design. Its
release preview names the item, and nothing of the change order is released
until the item is taken off.

It may also hold a file that was uploaded to a draft before the change order had
a version of its own. If another change order has released the draft since, the
release is refused, and the preview names the item and the file. Check the item
out on the change order again: its new version takes the file along, and the file
can be deleted there if nobody needs it. Taking the item off the change order
removes the file as well.

**`?max=` in `DATABASE_URL` takes effect.** The size of the connection pool that
it names used to be ignored: every such process opened one connection. Now it
opens that many, so compare it with the server's `max_connections` before you
start. A deployment without it opens up to 10 per process, as before.

**A transaction that is left idle for a minute is ended by the database.** Its
request fails, and the connection and its locks are free again.

Two settings control this, `DATABASE_POOL_MAX` and
`DATABASE_IDLE_TRANSACTION_TIMEOUT_MS`. Both have defaults, are listed in
`.env.docker.example`, and are read when a process starts — see
[Database Connections](../orchestration/configuration.md#database-connections).

## Upgrading an install created before v0.5.0

Pre-0.5 databases were created by `db:push`, which writes no migration
journal. Running `db:migrate` against one would replay the baseline from
the top and fail on the first `CREATE TABLE`. **A one-time stamp bridges
this:**

```bash
# 1. Back up the database.
# 2. See where db:baseline thinks the database sits. Writes nothing:
npm run db:baseline -- --check
# 3. Record the migrations it already satisfies:
npm run db:baseline
# 4. Apply the ones it does not, and every upgrade after this:
npm run db:migrate
```

`db:baseline` does not take your word for where the database is. It compares
the live schema against the snapshot committed beside each migration and
records **only the migrations that schema actually satisfies** — the rest stay
pending, and step 4 applies them for real. A database pushed at v0.5.0 gets
one migration recorded; one kept current with `db:push` against a later
release gets all of them. Either is fine, and neither needs an old checkout.

One kind of migration the schema cannot vouch for: a migration that changes
rows and nothing else. `db:baseline` places the database at the migration
before it, says so, and leaves it pending; step 4 applies it. Every such
migration is written to be applied to a database that already carries its
effect, and `db:check-backfills` proves it by applying each one twice.

The tree ships none at the moment — the change-order vocabulary rename and the
two that followed it were the first, and the fold described below put them in
a file that also changes the schema. The mechanism stays because the next one
will need it, and both checks still cover it.

That precision is not decoration. Drizzle's migrator resumes from the newest
row in the journal rather than checking each migration off, so a migration
recorded without having run is not retried later — `db:migrate` reports
success, applies nothing, and the columns and constraints it skipped surface
much later as errors nobody connects back to the upgrade.

`db:baseline` refuses, rather than guessing, when the live schema matches no
committed migration exactly. That means the database is between releases:
bring it to a released schema (check out that release, run `npm run db:push`
once) and run it again. `--check` reports the same verdict and exits non-zero
on refusal, so it can gate an upgrade script before anything is written.

#### If a previous stamp recorded too much

Before this behaviour existed, `db:baseline` recorded the _whole_ journal
whatever the database contained. On a v0.5.0 checkout that was the same thing
— there was only the baseline to record — but run from a later checkout it
marked every migration as applied, and `db:migrate` has been doing nothing
ever since.

`db:baseline` now detects this instead of blessing it: it names the migrations
recorded without having run and prints the `DELETE` that trims the journal
back to what the schema really satisfies. Back up first, run it, then
`npm run db:migrate` applies the rest properly. Running `db:baseline --check`
on any database stamped by an older build is the quickest way to find out
whether this happened to you.

### Preflight the data-dependent migrations

The migrations applied after the stamp validate against data the pre-0.5
schema allowed, and two of them refuse rather than repair: the items
identity unique — which `NULLS NOT DISTINCT` makes bite for the design-less
item types the old constraint never checked — and the versioning-graph
foreign keys. Both have a report-only preflight. Run them first, so a
collision arrives as a list of rows rather than as an aborted upgrade
window:

```bash
npm run db:check-duplicates   # names the colliding design-less identities
npm run db:check-orphans      # dangling versioning pointers, counted per edge
```

Each exits non-zero when it finds anything, so either can gate an upgrade
script. `db:check-orphans` also labels every edge with what the migration
will do about it: the inert classes (stale provenance pointers, tracking
rows left behind on archived branches) are cleaned by the file itself,
while a dangling `commits.parent_id` / `commits.branch_id` or a
`branches.head_commit_id` / `base_commit_id` aborts it on purpose — that is
history corruption, and a human decides. Read the `branch_items` edges the
same way: the cleanup covers archived branches only, so a dangler on a live
branch aborts too.

An abort is not a half-upgrade. `ADD CONSTRAINT` validates inside the
migration's transaction, so a refusal rolls that file back and leaves the
database exactly where it started; resolve the rows the report names and
run `db:migrate` again. Neither check is pre-0.5-specific — any install
that has not yet applied the post-v0.5.0 migrations can run them — but
pre-0.5 databases are where the offending rows accumulated.

### In Docker

The published image carries `tsx` and `drizzle-kit` as admin tools:

```bash
docker exec cascadia-app npm run db:baseline              # once
docker exec cascadia-app node scripts/drizzle.mjs migrate # every upgrade
```

> **Compose note:** `docker-compose.yml` boots through
> `scripts/boot-migrate.ts`, which applies committed migrations and then
> starts the server. This is the release the previous note promised; the
> boot command is no longer `push --force`.
>
> **A stack that never ran the stamp above will not start.** Its database
> has tables and no journal, which is indistinguishable from a database
> whose migrations were lost — so boot refuses rather than replaying the
> baseline over live data. It changes nothing and prints the one command
> that fixes it:
>
> ```bash
> docker exec cascadia-app npm run db:baseline
> ```
>
> Restart after stamping. Every boot from then on applies whatever is new
> and does nothing when there is nothing new, so restarts stay free.
>
> The demo stacks (`docker-compose.demo*.yml`) still use `push`
> deliberately — they are throwaway.

### Rolling back

Migrations are forward-only. There is no `down` step and no
`drizzle-kit rollback`: rolling back means stopping the stack, restoring
the backup step 1 of the stamp procedure tells you to take, and starting
the previous image tag.

That is the whole reason for the backup, and the reason an applied
migration is never edited. Note the mechanism, because it is not the one
people assume: the journal stores each file's hash but **nothing ever
compares it**. Drizzle decides what to apply from the timestamp alone
(`created_at < folderMillis`), and neither `boot-migrate` nor `db:baseline`
looks at hashes either. So editing an applied migration does not fail
loudly — it does nothing at all on databases that already ran it, and those
databases silently diverge from ones that run the edited file later. That is
worse than an error, and it is why the rule is absolute. Fix forward with a
new migration.

## Version identification

`GET /api/v1/health` reports the running version, the admin page shows it,
and images carry `org.opencontainers.image.version`. Check it before and
after an upgrade.

## Consolidating unpublished migrations

A migration is _unpublished_, in this document's sense, while `main` has
never carried it: it has reached no database other than a development one.
Before it first lands on `main`, a run of them may be folded into a single
file — which is what happened to the
nineteen that the two remediation
programs produced after `v0.5.0`. It happened in two passes: the first
program's were folded while the second was still running, and the result was
folded again with the second's into the same `0001_remediation`. Folding a
file that is itself a fold is fine; what matters is that nothing in it had
ever reached `main`.

This is the standing practice, not an occasional cleanup: each wave of
development reaches `main` as **one** new migration, folded from
however many the work minted on its branch. Development iterates freely
there; what lands is the consolidated result.

This is allowed because it is not an edit in the sense above: no database
that ran those files ends up disagreeing with one that runs the consolidated
one. Three things make that true, and all three have to hold:

1. **Every folded migration is one `main` has never carried.** A release tag
   is not the line — `main` is. A production database can only be tracking
   what `main` has carried, tagged or not, so check what `main` already holds
   under `cascadia-app/drizzle/`: anything there stays where it is, forever.
   (This is stricter than the release check the first fold used —
   `git ls-tree -r --name-only v0.5.0 -- cascadia-app/drizzle/` — which is only
   equivalent while nothing has landed since the tag.)
2. **The consolidated file keeps the `when` of the _last_ migration it
   folds.** Drizzle applies on `created_at < folderMillis`, so the timestamp
   chosen decides exactly which databases skip the file, and only one choice
   draws that line in the right place. A fresh timestamp makes _every_
   database re-run statements it already has, and `ADD CONSTRAINT` fails for
   anyone tracking `main`. The **first** folded `when` skips for every
   database at or past the first folded file — which includes the ones that
   stopped in the middle and are missing the rest, so they skip silently and
   stay short of the schema. The **last** folded `when` skips only for a
   database whose high-water mark reached the final folded file, and reaching
   it means every earlier one was applied too: precisely the set that already
   contains the whole file. Everything else re-runs the file, which either
   succeeds (a released install, a fresh one) or fails loudly (a half-migrated
   one) — never silently.
3. **It is a concatenation, never a regeneration.** `db:generate` emits the
   schema delta; it does not know about the hand-written pre-cleanup blocks
   that null dangling pointers before validation, or the guards that abort on
   history corruption on purpose. Regenerating drops all of them, which is
   invisible on an empty database and destroys a populated upgrade.

A fold can also change what kind of migration the wave **is**, which is worth
checking rather than assuming. A run of data-only migrations concatenated with
one that alters the schema produces a file that is no longer data-only:
`db:baseline` can see this one in the schema, so it stamps the file instead of
stopping before it, and `check-migration-backfills.mjs` stops applying it a
second time of its own accord. The guards on the row statements are still what
protects a database carrying their effect but not the schema mark, so the
scenarios that proved them say `applyTwice` and go on proving them — losing
that proof as a side effect of a fold is exactly the kind of silent gap these
checks exist to close. `isDataOnly` in `scripts/migration-row-dependence.mjs`
is what both behaviours read.

Rule 2's first-versus-last distinction is not hypothetical; the rule reads
the way it does because of this. The v0.5.1 fold first shipped carrying the
**first** folded `when`, and a dev database that had tracked `main` as far as the original
`0001_remediation` compared against a timestamp _equal_ to the consolidated
file's — not less than it — so `db:migrate` skipped the file, printed
`migrations applied successfully!`, and exited 0 against a database it had not
touched. Replaying that stop point leaves the schema short of columns
(`change_orders.description`, `jobs.retry_delays`), constraints, indexes, and
one predicate that had since narrowed a unique index — so every query that
selects change-order columns fails with Postgres `42703`, which is what a login
turns into: the dashboard's `/stats` tile 500s while the page still renders,
because each widget catches its own failure.

A half-migrated database still cannot be _upgraded_ by a fold — the file
replays statements it already ran and `ADD CONSTRAINT` fails. The point of the
last-folded `when` is that it fails rather than lies; recover such a database
with `db:push` (dev) or by restoring the backup and migrating forward from the
last release (an install). Note that `db:baseline` is not the recovery: it
stamps only a database whose journal is empty, and no-ops on one that is
already stamped.

The snapshot chain needs the same care: keep the **last** folded
`NNNN_snapshot.json` as the survivor, re-pointed at the baseline's `id`.
Keeping the baseline's own would make the next `db:generate` re-emit
everything the consolidated file already contains.

Verify it five ways before committing — statement-for-statement equality
against the files being replaced, schema equality between the old and new
sequences on empty databases, a no-op run against a database that already
applied the sequence, a run against a database stopped **partway** through it,
and a real upgrade of a _seeded_ database at the last released version.
`npm run db:check-backfills` is the last of those for every statement that
touches rows, and it runs in CI; the rest are still manual.

The partway run is the one that was missing when v0.5.1 was folded, and it is
the only one that distinguishes a right timestamp from a wrong one — every
other check passes either way, because they all start from a database that is
at the baseline or at the end. Build it by applying the pre-fold files up to
some middle tag, stamping `drizzle.__drizzle_migrations` with that tag's
`when`, and running `db:migrate`. It must not report success without applying
the file: exit 0 with an unchanged journal is the failure this is looking
for.

## Rules for maintainers

- Every schema change ships with its migration — run `npm run db:generate`
  and commit what appears under `cascadia-app/drizzle/`. That includes a
  module's tables (`cascadia-design-engine/src/db/schema/`), which reach
  drizzle-kit through `cascadia-app/src/modules.schema.ts`. CI fails otherwise.
- Never edit a committed migration file. Nothing verifies the stored hash,
  so an edit does not fail — it silently divides your installs into those
  that ran the old statements and those that ran the new. Fix forward with a
  new migration.
- **Consolidating unpublished migrations is the one exception**, and it is a
  deliberate operation rather than an edit — see "Consolidating unpublished
  migrations" above. It happens once per wave, right before the release that
  ships it, so each release carries at most one new migration.
