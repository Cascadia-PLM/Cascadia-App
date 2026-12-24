# Test Utilities

Shared helpers and fixtures for Vitest unit/integration tests. Import these
from test files via the `@test/` or `@/__tests__/` path aliases.

## Before your first run: provision the test database

The suite runs against **`TEST_DATABASE_URL`, not `DATABASE_URL`**, and refuses
to start without it. This is not belt-and-braces: the suite truncates tables and
commits shared config rows — `item_type_configs` holds one row per item type for
the whole run — so pointed at your development database it rewrites the data you
were working with.

```bash
createdb -U postgres cascadia_test
npm run test:db:push
```

Then add to `.env`:

```
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cascadia_test
```

No seeding step: `global-setup.ts` seeds the lifecycle rows on every run, and
everything else a suite needs it builds itself. `test:db:push` uses `push` rather
than `migrate` because the database is disposable and CI's Unit Tests job builds
its schema the same way. Re-run it after a schema change.

Two things `test:db:push` does not do for you. It cannot finish unattended when a
previous run left committed rows in a table whose change needs a truncate:
drizzle-kit prompts, and `--force` does not answer that prompt, so empty the
disposable database first (`TRUNCATE items CASCADE`, then push). And it does not
notice a change to a partial index's `WHERE` predicate alone: drop that index in
the test database and push again, or the suite runs against the old predicate.

Nothing is derived. A guessed `${dev}_test` would still be a database nobody
chose, and on a machine with more than one Cascadia checkout the guess lands in
another checkout's data.

## Layout

```
src/__tests__/
├── helpers/
│   ├── db.ts            — TestDatabase class (transaction-per-test isolation)
│   ├── concurrent-db.ts — ConcurrentTestDatabase, for genuine race tests
│   └── index.ts         — re-exports
└── fixtures/
    ├── users.ts         — TestUser type, insertTestUser, role helpers
    ├── items.ts         — part/document/etc. factories
    ├── lifecycles.ts    — system user + Part lifecycle seeding + config override
    └── index.ts         — re-exports
```

(A previous generation of mock-based helpers — a mock auth layer, a mock
vault, an API client wrapper, a fluent data builder, a provider-wrapping
render — accumulated ~2,500 lines with zero consumers and was deleted. The
real suites talk to a real Postgres and, for routes, the real Hono app; see
the idioms below.)

## Two environments: node by default, jsdom for `.test.tsx`

The suite runs as two Vitest projects split by file extension (TEST-4):
`.test.ts` files run under the **node** environment with `setup.node.ts`;
`.test.tsx` files run under **jsdom** with `setup.dom.ts` (RTL cleanup,
jest-dom matchers, the Radix window/Element polyfills). The extension is the
routing: a component or hook test must be named `.test.tsx`, or it runs
without a DOM and `document` is undefined. Run one side with
`npx vitest run --project node` / `--project dom`.

## TestDatabase — transaction-per-test isolation

Every service test uses `TestDatabase` with transaction rollback for isolation.
The shape is consistent across the suite:

```typescript
import { TestDatabase } from '@/__tests__/helpers/db'

describe('MyService', () => {
  const testDb = new TestDatabase()

  beforeAll(async () => await testDb.setup())
  afterAll(async () => await testDb.teardown())
  beforeEach(async () => await testDb.beginTransaction())
  afterEach(async () => await testDb.rollback())

  it('holds invariant X', async () => {
    // Work happens inside an open transaction. afterEach rolls it back —
    // nothing persists between tests.
  })
})
```

**Do not use `db.transaction()` inside your test body** — the SUT may already
call it and postgres.js deadlocks on nested `BEGIN` with a single-connection
pool. Let the services manage their own transactions; just pass `testDb.db`.

## Choosing a harness

Two harnesses, and picking the wrong one produces a test that passes while
proving nothing.

| Use                      | When                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `TestDatabase`           | Almost always. One transaction per test, rolled back — fast, and perfectly isolated.    |
| `ConcurrentTestDatabase` | The test reasons about **committed** state, or about two callers genuinely overlapping. |

**The rule that decides it: does the code under test need its writes to be
committed?** Three shapes do, and every one of them fails silently on the gate
harness rather than erroring:

- **Anything that reads a committed `seq`.** The domain event log assigns `seq`
  in a deferred constraint trigger that runs inside `COMMIT`. On a harness that
  rolls back, the trigger never fires, every event keeps a null `seq`, and a
  consumer scanning `seq > cursor` sees **an empty log** — so the test passes,
  asserting nothing happened, which is exactly what it was supposed to disprove.
- **Anything a background runner reads.** A consumer poll, a delivery pump, a job
  worker: they read the module-level connection, not your open transaction, so
  fixtures written on `testDb.db` are invisible to them.
- **Anything asserting two callers race.** One connection cannot overlap with
  itself.

A third, `SmallPoolDatabase` (`helpers/small-pool.ts`), is
`ConcurrentTestDatabase` with fewer connections than callers. It asks one
question: does the operation finish when every connection is taken?

### A query that ignores its transaction

Inside a transaction `db` throws instead of asking the pool for a second
connection (`docs/development/database-patterns.md`, "One Connection at a
Time"). That covers every transaction the **application** opens, through
`db.transaction` or `withTx`. The gate transaction of `TestDatabase` is not one
of them, nor is a `testDb.db.transaction` in a test body. To prove that a
service keeps to the transaction it is handed, open that one with `db` from
`@/db`.

### Four disciplines, because it really commits

`ConcurrentTestDatabase` writes rows that other files in the parallel pool can
see and that outlive a failed test. Four rules follow, and each was learned by
breaking one:

1. **Clean up by the ids you created** — never by type, never by truncation. A
   suite that deletes `domain_events` by event type eats other suites' events; a
   suite that truncates takes the whole run down with it.
2. **Scope every emptiness assertion.** "The table is empty" is never true here:
   other suites' committed rows are in it. Assert on a test-local event type, a
   test-local consumer id, or the specific ids you captured.
3. **Give every shared-key row a per-run id.** A consumer id, a subscription
   name, a settings key: `` `test.thing-${randomUUID().slice(0, 8)}` `` so a
   re-run never inherits the last run's state and two parallel files never
   contend.
4. **Never assert a constant duration.** See the section below.

### Arrange states an operator can actually reach

A test that pokes a row into a shape no code path produces proves nothing about
the path it claims to test. Driving a consumer's recovery by hand-writing its
cursor row, for instance, leaves the backoff timestamp set and the next run
returns `waiting` — whereas `resumeEventConsumer`, the operator's actual path,
clears the backoff _and_ the failure state. Call the real function.

## Race tests: never assert a constant duration

`ConcurrentTestDatabase` (`helpers/concurrent-db.ts`) hands out real, separate
connections so two callers can genuinely overlap. What it cannot do is make the
machine fast: this suite runs its files in parallel, and a perfectly overlapped
pair of 200 ms operations can still exceed any constant you pick under load. An
early harness self-test asserted that two 200 ms sleeps finish in under 500 ms,
and went flaky on its second full run.

**Measure a serial baseline in the same test and compare the two**, rather than
picking a number. `helpers/concurrent-db.race.test.ts` is the worked example —
copy its shape for any later test that wants to assert overlap.

For a check that is followed by a write, overlap by chance is not enough. Use
`overtakenBy(write, caller)`: it keeps the transaction of `write` open until
`caller` waits on a lock that it holds, commits it then, and answers how
`caller` ended. No timing is involved, so the interleaving is the same on every
run.

## Seeding shared tables

Some tables (`workflow_definitions`, `item_type_configs`) are _not_ cleared
by transaction rollback because they hold config that services read during
operation. They must be seeded in `beforeAll` with idempotent inserts.

### Use the shared fixture

`fixtures/lifecycles.ts` exports the canonical Part lifecycle seeding:

```typescript
import {
  SYSTEM_USER_ID,
  seedStandardPartLifecycle,
} from '@/__tests__/fixtures/lifecycles'

beforeAll(async () => {
  await testDb.setup()

  // System user + Part lifecycle + Part item-type link in one call
  await seedStandardPartLifecycle(testDb.db)

  // Any test-specific seeding goes here (e.g. an ECO workflow with a
  // file-specific unique ID to avoid races with other tests)

  await ItemTypeRegistry.reload()
})
```

Finer-grained helpers (`seedSystemUser`, `seedPartLifecycle`,
`seedPartItemTypeConfig`) are exported if you only need one.

### Writing your own seed for workflow-shaped data

If your test needs a different workflow definition (e.g. a custom ECO workflow
with distinct state transitions), keep it inline in that test file. Two rules:

1. **Use a unique UUID** for the definition ID — otherwise you race with
   other test files' seed data. Any UUID ending in a value not listed in
   `src/items/lifecycle-ids.ts` is safe.
2. **Seed in `beforeAll`, not `beforeEach`** — inserts there auto-commit and
   hold locks for ~1ms. `beforeEach` sits inside the gate transaction and
   holds locks for the full test duration, which deadlocks under parallelism.

Use `.onConflictDoNothing()` for unique IDs: first writer wins, and nothing
that already exists is disturbed.

### Overriding a shared config row

`item_type_configs` and `workflow_definitions` hold **one row per item type for
the whole instance**. A `beforeAll` write is outside the gate transaction, so
overriding one is not scoped to your suite: the row survives the suite, the
file, and the run. Six suites overrode a row and never wrote it back, so which
lifecycle `Task` pointed at depended on which suite had last touched the
database — and a test reading it was asserting on file order.

Never write those tables with a bare `.onConflictDoUpdate(...)`. Use the helper,
in the test's own transaction, where the rollback is the undo:

```typescript
import { overrideItemTypeConfig } from '@/__tests__/fixtures/lifecycles'

beforeEach(async () => {
  await testDb.beginTransaction()
  await overrideItemTypeConfig(testDb.db, 'Issue', {
    lifecycleDefinitionId: FREE_LIFECYCLE_ID,
  })
  // ...
})
```

Make it the first statement of the transaction. The row is locked until the
rollback, so two suites that override the same type take turns; a suite that
came to that lock holding another one could deadlock. The rollback undoes the
row, not what `ItemTypeRegistry` loaded from it: a later block of the same file
that wants the default back calls `ItemTypeRegistry.reload()`.

Do not commit the override in `beforeAll` and undo it in `afterAll`. A run that
is interrupted never gets to its `afterAll`, and two suites doing it side by
side each put back what the other one wrote. The helper does return the undo,
for an item type that is the file's own (`LifecycleFixture` in
`LifecycleService.test.ts`).

`npm run test:hygiene:check` sees to it that the helper is used, not where, and
CI runs it in the Lint job. A file whose override genuinely lives inside the
gate transaction and is undone before the rollback declares that in a
`// test-config-hygiene: <why>` comment; `CheckoutService.test.ts` is the one
such file.

A suite that needs a link still says so itself, rather than trusting whatever
the database holds.

### Roles are seeded for you

`global-setup.ts` commits the built-in roles once, before any worker forks, so
`insertTestUserWithRole` finds them and inserts nothing. Do not add your own
copy of a built-in role: `roles.name` is unique, and suites inserting the same
name from inside their own rolled-back transactions is a deadlock, not a
duplicate — it cost 9 to 12 failures per full run, in a different set of tests
each time. A role that is genuinely test-specific gets a unique name
(`createCustomTestRole`).

## Fixtures

| Fixture                                     | What it gives you                                                           |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| `insertTestUser(db, overrides?)`            | Creates a user with a unique email, returns `TestUser`.                     |
| `insertTestUserWithRole(db, roleName, ...)` | User + role + userRole join row.                                            |
| `insertTestPart(db, designId, userId, ...)` | Item row + parts extension row.                                             |
| `seedStandardPartLifecycle(db)`             | System user + Part lifecycle + Part item-type config.                       |
| `overrideItemTypeConfig(db, type, patch)`   | Shared-config override, in the test's own transaction (see above).          |
| `SYSTEM_USER_ID`                            | Fixed UUID for the seeding-only system user.                                |
| `PART_LIFECYCLE_DEFINITION`                 | The canonical lifecycle object (states, transitions, changeActionMappings). |

## Route tests — real app, real session

Route tests do not mock auth or HTTP: they build the in-process Hono app and
authenticate with a real session cookie, so the whole middleware stack —
session validation, permissions, program scoping — runs exactly as in
production. The pattern
(`src/server/routes/designs.post-merge-structure.test.ts`):

```typescript
import { SessionManager } from '@/auth/session'

const cookie = `session=${(await SessionManager.createSession(user.id)).sessionToken}`
const res = await app.request('/api/v1/designs/...', {
  headers: { cookie },
})
```

## Component and hook tests

The `.test.tsx` files use `@testing-library/react` directly — `render`,
`renderHook`, `screen` — with no project-specific wrapper. A hook that needs
StrictMode double-mount coverage passes
`renderHook(..., { reactStrictMode: true })`; a hand-rolled
`<React.StrictMode>` wrapper double-renders but does **not** double-fire
effects, and misses duplicate mount-effect bugs. Golden examples:
`src/hooks/useListSelection.test.tsx`,
`src/components/work-orders/useInstructionRun.test.tsx`.

## A new test file needs `npm run typecheck`, not just vitest and eslint

A fixture can run green and lint clean and still fail `tsc` — two PRs went red
that way. The usual cause is a generic service method: `ItemService.create` is
generic over `BaseItem`, so an untyped object literal has nowhere to put
`partType` or `outputPartId`. **Name the generic** —
`ItemService.create<Part>({ ... })` — rather than reaching for the `as never`
the older suites use. `as never` compiles, but it types the returned row
`never`, so the next line that reads `.id` off it fails instead.

## Writing tests — philosophy

See [`CLAUDE.md`](../../CLAUDE.md#testing-philosophy) for the three-gate rule:
write tests for files that mutate multi-entity state, gate access, or
implement non-obvious algorithms. Skip everything else.

Golden examples to pattern-match:

- `src/services/BranchService.test.ts` — branching invariants
- `src/services/ChangeOrderMergeService.test.ts` — ECO release invariants
- `src/services/VersionResolver.test.ts` — version resolution correctness
