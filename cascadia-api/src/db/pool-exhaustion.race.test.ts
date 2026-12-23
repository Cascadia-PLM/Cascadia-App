// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: items and branches
 *
 * Data-integrity gate, and availability with it. The rule: **code that holds a
 * database connection never waits for a second one.** A transaction keeps its
 * connection until it ends. One that asks the pool for another while it is
 * open works for years and then stops the whole server: as soon as as many
 * people save at the same moment as the pool has connections, each of them
 * holds one and waits for one, and nothing in the process will ever let go.
 * Sign-in, reads and health checks queue behind them until a restart.
 *
 * So, for every operation that writes: any number of simultaneous callers
 * finish, on any size of pool — and one caller finishes on a pool of one,
 * whatever the in-process caches happen to hold at that moment. See
 * `helpers/small-pool.ts` for how a freeze is recognised and ended.
 *
 * Change orders, and everything outside versioning, have suites of their own
 * beside this one.
 *
 * Run: npx vitest run cascadia-api/src/db/pool-exhaustion.race.test.ts
 */

import { afterEach, expect, it } from 'vitest'
import { and, eq, inArray } from 'drizzle-orm'
import type { Software } from '@cascadia/commons/items/types/software'
import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import {
  checkedOutPart,
  createAssembly,
  createDesign,
  createPart,
  createPartOnBranch,
  createReleasedPart,
  openBranch,
  unique,
} from '@/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  series,
  transactionBesideReader,
} from '@/__tests__/helpers/small-pool'
import {
  branchItems,
  branches,
  itemRelationships,
  itemVersions,
  items,
  software,
  softwareManifests,
} from '@/db/schema'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { LifecycleService } from '@/services/LifecycleService'
import { SoftwareSourceService } from '@/services/SoftwareSourceService'
import { UsageService } from '@/services/UsageService'

// Import to register item types
import '@/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

/** Who imported source in this test: the harness does not know manifests. */
const sourceAuthors = new Set<string>()

async function createSoftware(scope: SeededScope): Promise<string> {
  sourceAuthors.add(scope.user.id)
  const created = await ItemService.create<Software>(
    'Software',
    {
      itemType: 'Software',
      designId: scope.designId,
      name: `Firmware ${unique()}`,
    },
    scope.user.id,
  )
  return created.id!
}

const sourceFile = (body: string) => ({
  path: 'src/main.c',
  data: Buffer.from(body),
})

async function expectNamed(name: string, count: number) {
  const rows = await pool.db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.name, name))
  expect(rows).toHaveLength(count)
}

describePoolScenarios(pool, [
  {
    operation: 'creating an item',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from({ length: callers }, () => () => createPart(scope)),
      ),
    expectStored: async (scope, callers) => {
      const stored = await pool.db
        .select({ id: items.id, itemNumber: items.itemNumber })
        .from(items)
        .where(eq(items.designId, scope.designId))
      expect(stored).toHaveLength(callers)
      expect(new Set(stored.map((row) => row.itemNumber)).size).toBe(callers)
      // The commit that starts an item's history is best effort: a query
      // refused on the way to it would cost the history and say nothing.
      const versions = await pool.db
        .select({ itemId: itemVersions.itemId })
        .from(itemVersions)
        .where(
          inArray(
            itemVersions.itemId,
            stored.map((row) => row.id),
          ),
        )
      expect(new Set(versions.map((row) => row.itemId)).size).toBe(callers)
    },
  },
  {
    operation: 'importing an already released item',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from({ length: callers }, () => () => createReleasedPart(scope)),
      ),
  },
  {
    operation: 'updating an item',
    arrange: async (scope, callers) => {
      const parts = await series(callers, () => createPart(scope))
      return parts.map(
        (part) => () =>
          ItemService.update(
            part.id,
            { name: `Renamed ${scope.designId}` },
            scope.user.id,
          ),
      )
    },
    expectStored: (scope, callers) =>
      expectNamed(`Renamed ${scope.designId}`, callers),
  },
  {
    operation: 'importing the source of a software item',
    arrange: async (scope, callers) => {
      const softwareIds = await series(callers, () => createSoftware(scope))
      return softwareIds.map(
        (id) => () =>
          SoftwareSourceService.importFiles(
            id,
            [sourceFile(`// ${id}`)],
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'deleting an item',
    arrange: async (scope, callers) => {
      const parts = await series(callers, () => createPart(scope))
      return parts.map(
        (part) => () => ItemService.delete(part.id, scope.user.id),
      )
    },
  },
  {
    operation: 'revising an item',
    arrange: async (scope, callers) => {
      const parts = await series(callers, () => createPart(scope))
      return parts.map(
        (part) => () => ItemService.revise(part.id, 'B', scope.user.id),
      )
    },
  },
  {
    operation: 'creating an item on a branch',
    arrange: async (scope, callers) => {
      const branchIds = await series(callers, () => openBranch(pool, scope))
      return branchIds.map(
        (branchId) => () => createPartOnBranch(scope, scope.designId, branchId),
      )
    },
    expectStored: async (scope, callers) => {
      const added = await pool.db
        .select({ id: branchItems.id })
        .from(branchItems)
        .innerJoin(branches, eq(branches.id, branchItems.branchId))
        .where(
          and(
            eq(branches.designId, scope.designId),
            eq(branchItems.changeType, 'added'),
          ),
        )
      expect(added).toHaveLength(callers)
    },
  },
  {
    operation: 'checking an item out',
    arrange: async (scope, callers) => {
      const parts = await series(callers, () => createPart(scope))
      const branchId = await openBranch(pool, scope)
      return parts.map(
        (part) => () =>
          CheckoutService.checkout(
            { branchId, itemMasterId: part.masterId },
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'opening a released item for revision',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const part = await createReleasedPart(scope)
        const branchId = await openBranch(pool, scope)
        const [row] = await pool.db
          .select()
          .from(items)
          .where(eq(items.id, part.id))
        return () =>
          CheckoutService.ensureRevisionWorkingCopy(
            row!,
            branchId,
            scope.user.id,
          )
      }),
  },
  {
    operation: 'saving a checked-out item for the first time',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { part, branchId } = await checkedOutPart(pool, scope)
        return () =>
          CheckoutService.saveChanges(
            {
              branchId,
              itemId: part.id,
              changes: { name: `Saved ${scope.designId}` },
              commitMessage: 'edit',
            },
            scope.user.id,
          )
      }),
    expectStored: (scope, callers) =>
      expectNamed(`Saved ${scope.designId}`, callers),
  },
  {
    operation: 'saving a working copy again',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { part, branchId } = await checkedOutPart(pool, scope)
        const save = (itemId: string, name: string) =>
          CheckoutService.saveChanges(
            { branchId, itemId, changes: { name }, commitMessage: 'edit' },
            scope.user.id,
          )
        const { item } = await save(part.id, 'First')
        return () => save(item.id, `Saved again ${scope.designId}`)
      }),
    expectStored: (scope, callers) =>
      expectNamed(`Saved again ${scope.designId}`, callers),
  },
  {
    operation: 'saving new source on a checked-out software item',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const itemId = await createSoftware(scope)
        const { manifest } = await SoftwareSourceService.importFiles(
          itemId,
          [sourceFile('// first')],
          scope.user.id,
        )
        // A second tree to save, taken from an item of its own.
        const other = await SoftwareSourceService.importFiles(
          await createSoftware(scope),
          [sourceFile(`// second ${itemId}`)],
          scope.user.id,
        )
        expect(other.manifest.id).not.toBe(manifest.id)
        const [row] = await pool.db
          .select({ masterId: items.masterId })
          .from(items)
          .where(eq(items.id, itemId))
        const branchId = await openBranch(pool, scope)
        await CheckoutService.checkout(
          { branchId, itemMasterId: row!.masterId },
          scope.user.id,
        )
        return () =>
          CheckoutService.saveChanges(
            {
              branchId,
              itemId,
              changes: { manifestId: other.manifest.id },
              commitMessage: 'new source',
            },
            scope.user.id,
          )
      }),
  },
  {
    operation: 'deleting an item on a branch',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const part = await createReleasedPart(scope)
        const branchId = await openBranch(pool, scope)
        return () =>
          CheckoutService.deleteOnBranch(
            part.masterId,
            branchId,
            'remove',
            scope.user.id,
          )
      }),
  },
  {
    operation: 'cancelling a checkout',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { part, branchId } = await checkedOutPart(pool, scope)
        return () =>
          CheckoutService.cancelCheckout(part.masterId, branchId, scope.user.id)
      }),
  },
  {
    operation: 'checking an item in',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { part, branchId } = await checkedOutPart(pool, scope)
        return () =>
          CheckoutService.checkin(part.masterId, branchId, scope.user.id)
      }),
  },
  {
    operation: 'adding a line to a BOM',
    arrange: async (scope, callers) => {
      const parents = await series(callers, () => createPart(scope))
      const child = await createPart(scope)
      return parents.map(
        (parent) => () =>
          ItemRelationshipService.addRelationship(
            parent.id,
            child.id,
            'BOM',
            scope.user.id,
            { quantity: '1' },
          ),
      )
    },
    expectStored: async (scope, callers) => {
      const lines = await pool.db
        .select({ id: itemRelationships.id })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.sourceId))
        .where(eq(items.designId, scope.designId))
      expect(lines).toHaveLength(callers)
    },
  },
  {
    operation: 'adding a batch of lines to a BOM',
    arrange: async (scope, callers) => {
      const parents = await series(callers, () => createPart(scope))
      const children = await series(2, () => createPart(scope))
      return parents.map(
        (parent) => () =>
          ItemRelationshipService.addRelationshipBatch(
            children.map((child) => ({
              sourceId: parent.id,
              targetId: child.id,
              relationshipType: 'BOM',
              userId: scope.user.id,
              data: { quantity: '2' },
            })),
          ),
      )
    },
  },
  {
    operation: 'changing a line of a BOM',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const lineId = await createBomLine(scope)
        return () =>
          ItemRelationshipService.updateRelationship(lineId, scope.user.id, {
            quantity: '5',
          })
      }),
  },
  {
    operation: 'removing a line from a BOM',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const lineId = await createBomLine(scope)
        return () =>
          ItemRelationshipService.removeRelationship(lineId, scope.user.id)
      }),
  },
  {
    operation: 'using an item in another design',
    arrange: async (scope, callers) => {
      const part = await createPart(scope)
      const targets = await series(callers, () => createDesign(pool, scope))
      return targets.map(
        (targetDesignId) => () =>
          UsageService.createUsage(
            { definitionId: part.id, targetDesignId },
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'using several items in another design',
    arrange: async (scope, callers) => {
      const parts = await series(2, () => createPart(scope))
      const targets = await series(callers, () => createDesign(pool, scope))
      return targets.map(
        (targetDesignId) => () =>
          UsageService.createUsagesBatch(
            parts.map((part) => ({ definitionId: part.id, targetDesignId })),
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'copying an assembly into another design',
    arrange: async (scope, callers) => {
      const { parent } = await createAssembly(scope)
      const targets = await series(callers, () => createDesign(pool, scope))
      return targets.map((targetDesignId) => async () => {
        const copy = await UsageService.createUsageSubtree(
          { rootItemId: parent.id, targetDesignId },
          scope.user.id,
        )
        expect(copy.items).toHaveLength(2)
        expect(copy.relationshipsCreated).toBe(1)
      })
    },
  },
  {
    operation: 'archiving a workspace',
    arrange: async (scope, callers) => {
      const workspaces = await series(callers, () =>
        BranchService.createWorkspaceBranch(
          scope.designId,
          scope.user.id,
          `ws-${unique()}`,
        ),
      )
      return workspaces.map(
        (workspace) => () =>
          BranchService.archiveBranch(workspace.id, undefined, scope.user.id),
      )
    },
  },
  {
    operation: 'opening a workspace',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from(
          { length: callers },
          () => () =>
            BranchService.createWorkspaceBranch(
              scope.designId,
              scope.user.id,
              `ws-${unique()}`,
            ),
        ),
      ),
  },
])

// The item-type registry re-reads its table every half minute, and callers who
// arrive meanwhile share the one read. A query made by nobody's transaction,
// so nothing about the reader is wrong; it is the waiting that is.
it('a transaction does not wait for item types somebody else is reading', async () => {
  const scope = await pool.seedScope('shared-read')
  const part = await createPart(scope)
  const targetDesignId = await createDesign(pool, scope)

  await transactionBesideReader(
    pool,
    () => LifecycleService.getInitialStateId('Part'),
    (tx) =>
      UsageService.createUsage(
        { definitionId: part.id, targetDesignId },
        scope.user.id,
        tx,
      ),
  )
})

// After the scenarios' own hooks, so it runs ahead of the harness's cleanup:
// a manifest names its author, and would block deleting them.
afterEach(async () => {
  if (sourceAuthors.size === 0) return
  const written = pool.db
    .select({ id: softwareManifests.id })
    .from(softwareManifests)
    .where(inArray(softwareManifests.createdBy, [...sourceAuthors]))
  await pool.db
    .update(software)
    .set({ manifestId: null, draftManifestId: null })
    .where(inArray(software.manifestId, written))
  await pool.db
    .delete(softwareManifests)
    .where(inArray(softwareManifests.createdBy, [...sourceAuthors]))
  sourceAuthors.clear()
})

async function createBomLine(scope: SeededScope): Promise<string> {
  const { parent } = await createAssembly(scope)
  const [line] = await pool.db
    .select({ id: itemRelationships.id })
    .from(itemRelationships)
    .where(eq(itemRelationships.sourceId, parent.id))
  return line!.id
}
