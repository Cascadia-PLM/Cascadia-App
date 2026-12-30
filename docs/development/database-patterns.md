# Database Patterns

This guide covers the database conventions used in Cascadia, built on PostgreSQL 18+ with Drizzle ORM.

## Core Principles

1. **Always use Drizzle ORM** — never write raw SQL (except for migrations via `db.execute(sql\`...\`)`)
2. **Parameterized queries** — Drizzle handles parameterization automatically; never interpolate user input
3. **Use `.returning()`** — for `INSERT` and `UPDATE` operations to get the result back
4. **Use transactions** — for multi-step operations that must succeed or fail together

## Schema Conventions

Schema files live in `cascadia-api/src/db/schema/`. Each file defines related tables.

### The Two-Table Pattern

Cascadia uses a **two-table pattern** for items: a shared `items` table holds common fields, and type-specific tables hold type-specific fields.

```
items (base fields)          parts (type-specific)
┌──────────────────┐         ┌──────────────────┐
│ id (PK)          │    ┌───>│ itemId (PK, FK)  │
│ masterId         │    │    │ description      │
│ itemNumber       │    │    │ partType         │
│ revision         │────┘    │ material         │
│ itemType         │         │ weight           │
│ name             │         │ cost             │
│ state            │         │ leadTimeDays     │
│ designId (FK)    │         └──────────────────┘
│ commitId (FK)    │
│ createdBy (FK)   │    documents (type-specific)
│ modifiedBy (FK)  │    ┌──────────────────┐
│ attributes (JSONB)│──>│ itemId (PK, FK)  │
│ isDeleted        │    │ description      │
│ ...              │    │ fileId           │
└──────────────────┘    │ fileName         │
                        └──────────────────┘
```

The `items` table:

```typescript
// cascadia-api/src/db/schema/items.ts
export const items = pgTable(
  'items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    masterId: uuid('master_id').notNull(),
    itemNumber: varchar('item_number', { length: 100 }).notNull(),
    revision: varchar('revision', { length: 10 }).notNull(),
    itemType: varchar('item_type', { length: 50 }).notNull(),
    name: varchar('name', { length: 500 }),
    state: varchar('state', { length: 50 }).notNull().default('Draft'),
    isCurrent: boolean('is_current').default(true),
    designId: uuid('design_id').references(() => designs.id),
    commitId: uuid('commit_id').references(() => commits.id),
    attributes: jsonb('attributes')
      .$type<Record<string, unknown>>()
      .default({}),
    isDeleted: boolean('is_deleted').default(false),
    // ... timestamps, audit fields
  },
  (table) => [
    unique().on(
      table.itemNumber,
      table.revision,
      table.designId,
      table.itemType,
    ),
    index('idx_master_id').on(table.masterId),
    index('idx_item_type_state').on(table.itemType, table.state),
    index('idx_item_attributes').using('gin', table.attributes),
  ],
)
```

Type-specific tables reference `items.id` as their primary key:

```typescript
export const parts = pgTable('parts', {
  itemId: uuid('item_id')
    .primaryKey()
    .references(() => items.id, { onDelete: 'cascade' }),
  description: text('description'),
  partType: varchar('part_type', { length: 20 }),
  material: varchar('material', { length: 100 }),
  weight: decimal('weight', { precision: 10, scale: 3 }),
  cost: decimal('cost', { precision: 10, scale: 2 }),
  leadTimeDays: integer('lead_time_days'),
  // ...
})
```

### Column Type Conventions

| Data Type   | Drizzle Column                                  | Notes                               |
| ----------- | ----------------------------------------------- | ----------------------------------- |
| Primary key | `uuid('id').primaryKey().defaultRandom()`       | Always UUID, auto-generated         |
| Foreign key | `uuid('field').references(() => table.id)`      | With cascade where appropriate      |
| Short text  | `varchar('field', { length: N })`               | Use for constrained strings         |
| Long text   | `text('field')`                                 | Use for descriptions, content       |
| Money       | `decimal('field', { precision: 10, scale: 2 })` | Never use `float` for money         |
| Booleans    | `boolean('field').default(false)`               | Always provide a default            |
| Timestamps  | `timestamp('field', { withTimezone: true })`    | Always use timezone-aware           |
| JSON data   | `jsonb('field').$type<T>().default({})`         | Type the JSONB shape with `$type<>` |
| Enums       | `varchar('field', { length: 20 })`              | Use varchar, not pgEnum             |

### Index Conventions

Define indexes in the third argument to `pgTable`:

```typescript
export const items = pgTable('items', {/* columns */}, (table) => [
  unique().on(table.itemNumber, table.revision, table.designId, table.itemType),
  index('idx_master_id').on(table.masterId),
  index('idx_item_type_state').on(table.itemType, table.state),
  index('idx_item_attributes').using('gin', table.attributes), // GIN for JSONB
])
```

**Use a partial unique index — `uniqueIndex(name).on(...).where(...)` —
when uniqueness should hold only over a subset of rows.**
`changeOrderAffectedItems` keys one scope row per master per change order,
but a row can legitimately carry no master (`changeAction: 'create'` records
an item that doesn't exist yet), so the index excludes those rows instead of
uniquing on a value several rows share on purpose:

```typescript
export const changeOrderAffectedItems = pgTable(
  'change_order_affected_items',
  {/* columns */},
  (table) => [
    uniqueIndex('uq_coai_change_order_master')
      .on(table.changeOrderId, table.affectedItemMasterId)
      .where(sql`${table.affectedItemMasterId} IS NOT NULL`),
  ],
)
```

### Soft Delete Pattern

Items use soft deletes via `isDeleted`, `deletedAt`, and `deletedBy` columns. Use the `notDeleted()` filter helper:

```typescript
import { notDeleted } from '../db/filters'

// Always filter out soft-deleted items
const result = await db
  .select()
  .from(items)
  .where(and(eq(items.designId, designId), notDeleted()))
```

**`isDeleted` is the marker; `deletedAt`/`deletedBy` are the audit stamp that rides it.** Filter on `isDeleted` — via `notDeleted()`, the one spelling of the predicate, which treats NULL as "not deleted" because the column is nullable even though nothing writes NULL into it — and never on `deletedAt`. All three are written together in exactly one place: `ChangeOrderMergeService`'s `changeType === 'deleted'` arm, which obsoletes an item when its ECO merges. Nothing reads `deletedAt` or `deletedBy`; they exist to record who deleted the item and when. A soft-deleted row is history the system deliberately keeps, so treating the timestamp as a second visibility gate would invent a rule nothing else follows.

Soft-deletion is a visibility rule, not an authorization one. `requireItemAccess` in `auth/access.ts` consults none of the three columns by design — a soft-deleted row keeps its `designId`, so the access boundary it draws is still correct, and whether the caller should _see_ the row stays with the reader that fetches it.

## Common Query Patterns

### Import Operators

Import Drizzle operators explicitly — do not import unused ones:

```typescript
import { and, eq, or, desc, inArray, isNotNull } from 'drizzle-orm'
```

### Select with Filter

```typescript
const result = await db
  .select()
  .from(branches)
  .where(
    and(
      eq(branches.designId, designId),
      eq(branches.branchType, 'eco'),
      eq(branches.isArchived, false),
    ),
  )
  .orderBy(desc(branches.createdAt))
```

### Select Specific Columns

```typescript
const result = await db
  .select({
    id: branches.id,
    name: branches.name,
    designName: designs.name,
  })
  .from(branches)
  .innerJoin(designs, eq(branches.designId, designs.id))
  .where(eq(branches.ownerId, userId))
```

### Insert with Returning

Always use `.returning()` to get the inserted row back:

```typescript
const [branch] = await db
  .insert(branches)
  .values({
    designId,
    name: branchName,
    branchType: 'eco',
    changeOrderItemId,
    createdBy: userId,
  })
  .returning()
```

### Update with Returning

```typescript
const [updated] = await db
  .update(branchItems)
  .set({
    checkedOutBy: userId,
    checkedOutAt: new Date(),
  })
  .where(eq(branchItems.id, bi.id))
  .returning()
```

### Upsert (Insert or Update)

```typescript
await db
  .insert(itemTypeConfigs)
  .values({ itemType: 'Part', config: newConfig })
  .onConflictDoUpdate({
    target: itemTypeConfigs.itemType,
    set: { config: newConfig },
  })
```

**Only `onConflictDoUpdate` has a `target`/`set` split with its own
`targetWhere`.** `onConflictDoNothing` takes a single `where`, which must
restate the arbiter index's own predicate when the arbiter is a partial
index — get the key name wrong (e.g. write `targetWhere` on
`onConflictDoNothing`) and Drizzle silently drops it rather than rejecting the
call, so the predicate just vanishes from the generated SQL with no error.
Omit the predicate outright and Postgres does reject the statement ("no
unique or exclusion constraint matching the ON CONFLICT specification").

### Delete

```typescript
await db.delete(branchItems).where(eq(branchItems.id, bi.id))
```

### Conditional Query Building

Build where conditions dynamically using an array:

```typescript
const conditions = [eq(branches.designId, designId)]

if (filters?.branchType) {
  conditions.push(eq(branches.branchType, filters.branchType))
}
if (!filters?.includeArchived) {
  conditions.push(eq(branches.isArchived, false))
}

const result = await db
  .select()
  .from(branches)
  .where(and(...conditions))
```

### Query with Relational API

Drizzle provides a relational query API for simple lookups:

```typescript
const design = await db.query.designs.findFirst({
  where: eq(designs.id, designId),
  columns: { code: true },
})
```

### IN Clause

```typescript
import { inArray } from 'drizzle-orm'

await db.delete(items).where(inArray(items.id, itemIds))
```

## Transaction Usage

### Basic Transaction

```typescript
return db.transaction(async (tx) => {
  // Use 'tx' instead of 'db' for all queries inside the transaction
  const [item] = await tx
    .insert(items)
    .values({ ... })
    .returning()

  await tx.insert(parts).values({ itemId: item.id, ... })

  return item
})
```

### Transaction with Isolation Level

For operations requiring stronger consistency guarantees:

```typescript
return db.transaction(async (tx) => {
  const [branch] = await tx
    .insert(branches)
    .values({ ... })
    .returning()
  return branch
}, { isolationLevel: 'repeatable read' })
```

### Transaction Gotchas

- **Compose with `withTx`, never with bare `db.transaction()` in callees**: a service method accepts an optional trailing `tx?: TransactionClient`, threads it to callees, and wraps its own writes in `withTx(tx, fn)` from `@/db`. A callee that ignores the caller's `tx` and opens its own transaction commits independently on another pooled connection — the caller's rollback leaves those writes behind. See the `withTx` docblock in `cascadia-api/src/db/index.ts`.
- **Use `tx` consistently**: Inside a transaction callback, and in everything it calls, use the `tx` parameter, never the global `db` instance. The next section says why, and what tells you when you forget.
- **Keep transactions short**: Long-running transactions hold locks. Do preparation work before starting the transaction. PostgreSQL ends a transaction that sits idle for a minute (`DATABASE_IDLE_TRANSACTION_TIMEOUT_MS`), so nothing waits for a file, another service or a person inside one.

### One Connection at a Time

**Code that holds a database connection never waits for a second one.** A
transaction holds one connection until it ends. If something inside it asks the
pool for another, that works until as many writers are busy as the pool has
connections. Then each holds one and waits for one, and the process stops
answering.

The database handle enforces it. `db`, `autonomousDb`, `withTx` without a `tx`
and `reserveConnection` know whether the running code is inside a transaction.
Outside production they throw there, so any test that runs the code finds it. In
production they log `Second connection in a transaction` with the call stack,
once for each, and answer the query. That log line is a bug to fix.

When you meet it, in this order:

1. **Pass `tx` on.** Give the callee an optional trailing `tx?: TransactionClient`.
2. **Do it before the transaction opens.** Permission checks, numbering and
   reading what you are about to copy belong there.
3. **Do it after the commit.** `await afterCommit(() => …)` from `@/db` runs its
   work once the outermost transaction has committed, never after a rollback,
   and at once when there is no transaction. Use it for what others act on:
   clearing a cache, sending a message.

Work that may fail without failing the write (a best-effort `try`/`catch`) needs
a savepoint of its own, `tx.transaction(async (savepoint) => …)`, with every
query on `savepoint`. PostgreSQL refuses everything after a failed statement
until the savepoint around it is rolled back. Rethrow a failure for which
`isTransactionConflict` (`cascadia-api/src/db/retry.ts`) is true: a deadlock or a
serialization failure undid the work for another transaction's sake, and the
whole write has to be sent again.

Open savepoints on one `tx` one after another, not in a `Promise.all`. They
share a connection, so the second would be inside the first and go with it when
the first is rolled back.

`currentTransaction()` finds the transaction without a parameter. It is for the
two shared caches (`items/registry.ts`, `extensions/enablement.ts`) and for
`JobService.submit`, whose callers do not know that they reach the database.
Everything else takes `tx`, where a reader can see it.

### Editing an Item While It Is Released

Whether an item may be edited is judged before the write
(`ItemService.requireContentEditable`), and a change order can release the item
in between. So the judgement goes with the write: every transaction that writes
an item's fields, lines, files, source or instruction steps **begins with
`holdContent`** (`cascadia-api/src/items/hold-content.ts`).

```typescript
const branch = await ItemService.requireContentEditable(item, userId)

await db.transaction(async (tx) => {
  await holdContent(tx, [{ item, branch }])
  await tx.insert(vaultFiles).values({ ... })
})
```

`holdContent` refuses with a `ConflictError` (409) when the item has been
released, replaced or deleted since, or its branch closed. Otherwise the
release waits for the write and includes it. It writes the row without changing
it, because a lock alone does not tell a serializable transaction that waited
that something has happened.

A change order that opens a draft holds main's version in the same way before it
copies it (`ChangeOrderService.createRevisionWorkingCopy`). An edit on main that
is under way is then in the copy. One that comes later is refused with a
`BranchProtectionError` (403), because `holdContent` asks once more whether a
change order has the item. An entry marked `isOnlyRead`, which the write names or
copies and does not edit, is not asked about.

A write that adds to a branch without making a commit there (a copy, a
reference) uses `holdBranch` in the same way, after `holdWorkflow`, which makes
a submit, a release or a delete of the change order wait for it.

A write that **names** an item without a revision, a new line for instance,
holds that item as well (`draftsNamed`). Its first release takes along what
names it, and has to find the new line among that.

### Lock Order

Two transactions that lock the same rows in a different order wait for each
other until PostgreSQL ends one of them. Everybody takes them in this order,
each kind by id:

1. `workflow_instances`: the change order's workflow, shared for whoever adds
   to the change order
2. `branch_items`
3. `items`
4. `branches` (a commit takes its branch's row, so commit last)

Lock all but the first with `.for('no key update')`. `.for('update')` also waits for everyone who
is adding a row that points at the one you want. On a branch or a design,
colleagues never stop doing that. `holdInOrder` takes several rows at once in
this order. The exceptions, and the reasons for them, are in the comment at the
top of `hold-content.ts`.

## Migration Workflow

Migration SQL is emitted into the app's own `drizzle/` directory, next to the
config — app-relative for the same reason the config lives in the app: the
schema is composed there, in `modules.schema.ts`, so the migration history it
generates belongs to that composition.

### Schema Change Workflow

1. **Edit schema** in `cascadia-api/src/db/schema/*.ts`
2. **Apply to dev database**: `npm run db:push` (pushes schema directly)
3. **Keep seeds truthful**: if the change affects seeded data shapes, update
   `scripts/seed-minimal.ts` in the same commit — fresh databases are built
   from push + seeds, so seeds are the source of correct data

**`db:push` does not rewrite an index whose only change is its predicate.**
`drizzle-kit push` diffs indexes by name, columns, and uniqueness — not by
`WHERE` clause — so narrowing (or widening) a unique index's predicate on a
database that already has the old index leaves the stale definition in place,
silently. CI and released installs never see this: CI provisions a fresh
database per run (which creates the new form directly), and released installs
upgrade via `db:migrate`, whose migration SQL carries an explicit
`DROP INDEX`/`CREATE INDEX` pair. Only a long-lived dev or test database can be
stuck on the old index.

If a predicate-only index change doesn't seem to take effect after `db:push`,
apply the DDL by hand instead of chasing a code bug — for example, narrowing a
unique index to a partial one:

```sql
DROP INDEX your_table_your_column_idx;
CREATE UNIQUE INDEX your_table_your_column_idx
  ON your_table (your_column) WHERE <new predicate>;
```

### Adding a Column

Edit the schema file:

```typescript
// In cascadia-api/src/db/schema/items.ts
export const parts = pgTable('parts', {
  // ... existing columns
  newField: varchar('new_field', { length: 100 }), // Add new column
})
```

Then apply:

```bash
npm run db:push       # Applies to dev database
```

### Data-only migrations

A backfill, a dedup, a rename of seeded rows — anything that changes rows
and not the schema — is a committed migration like any other, minted empty
and written by hand:

```bash
node scripts/drizzle.mjs generate --custom --name=<what_it_changes>
```

Two rules follow from how such a migration reaches an install:

- **It must be safe to apply twice.** `db:baseline` places a pre-v0.5
  database by its schema, which a data-only migration leaves untouched, so
  the stamp stops before it and `db:migrate` applies it — possibly to a
  database that already carries its effect. Guard every statement
  (`WHERE name = 'the old name'`, `WHERE settings ? 'oldKey'`) so the second
  run matches nothing.
- **It ships with a scenario** in `scripts/check-migration-backfills.mjs`,
  which seeds the rows it exists to handle, applies it and asserts — and,
  for a migration with no DDL, applies it again and asserts again. The
  ratchet there refuses a row-dependent migration that has none.

The row statements at the top of
`0004_change_management_and_design_structure` in `cascadia-app/drizzle/`
are the shape to copy — each one guarded so the second run matches nothing.
That file itself is no longer data-only: it is five migrations folded into one
before publication, and two of them tightened a column. See "Consolidating unpublished migrations" in
[the upgrade guide](../deployment/upgrading.md) for what a fold does to this
classification, and to the second-application proof that goes with it.

### Self-Referencing Foreign Keys

Drizzle has issues with circular references. For self-referencing FKs, use a plain `uuid()` column without `.references()` and add the FK constraint via raw SQL migration:

```typescript
// In schema — no .references()
parentId: (uuid('parent_id'),
  // In migration script
  await db.execute(sql`
  ALTER TABLE my_table
  ADD CONSTRAINT fk_parent
  FOREIGN KEY (parent_id) REFERENCES my_table(id)
`))
```

## Database Reset and Seeding

For development and testing:

```bash
npm run db:reset              # Truncate all tables
npm run db:reset:seed         # Truncate + minimal seed (admin, roles, lifecycles)
```

Always truncate before reseeding to avoid duplicate key violations. Seed scripts use `onConflictDoNothing()` for idempotency, but complex seeds with multiple related records can still conflict on unique constraints.

## Drizzle Studio

For visual database exploration during development:

```bash
npm run db:studio
```

Opens a web UI at `https://local.drizzle.studio` for browsing tables, running queries, and inspecting data.
