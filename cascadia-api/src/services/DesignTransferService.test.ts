// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { randomUUID } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { and, eq } from 'drizzle-orm'
import { DesignTransferService } from './DesignTransferService'
import { DesignService } from './DesignService'
import { BranchService } from './BranchService'
import { CommitService } from './CommitService'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import {
  branchItems,
  branches,
  commits,
  designCrossReferences,
  domainEvents,
  itemRelationships,
  itemVersions,
  items,
  parts,
  programs,
  vaultFiles,
} from '@/db/schema'
import {
  BranchProtectionError,
  ConflictError,
  ResourceLockedError,
  ValidationError,
} from '@/errors'
import { takeFirst } from '@/db/take-first'
import '@/items/registerItemTypes.server'

describe('DesignTransferService', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let programId: string
  let sourceDesignId: string
  let targetDesignId: string

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()

    user = await insertTestUser(testDb.db)

    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Move Design Test Program',
          code: `MD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdBy: user.id,
        })
        .returning(),
    )
    programId = program.id

    const source = await DesignService.create(
      {
        programId,
        name: 'Source Engineering',
        code: `SRC-${Date.now()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    sourceDesignId = source.id

    const target = await DesignService.create(
      {
        programId,
        name: 'Target Library',
        code: `LIB-${Date.now()}`,
        designType: 'Library',
      },
      user.id,
    )
    targetDesignId = target.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function uniqueNumber(prefix = 'P'): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  }

  async function insertPart(options?: {
    designId?: string
    itemNumber?: string
    revision?: string
    state?: string
    usageOf?: string | null
    partType?: string
  }) {
    const masterId = randomUUID()
    const item = takeFirst(
      await testDb.db
        .insert(items)
        .values({
          masterId,
          itemNumber: options?.itemNumber ?? uniqueNumber(),
          revision: options?.revision ?? '-',
          itemType: 'Part',
          name: 'Test Part',
          state: options?.state ?? 'Draft',
          designId: options?.designId ?? sourceDesignId,
          usageOf: options?.usageOf ?? null,
          sysmlType: options?.usageOf ? 'PartUsage' : 'PartDefinition',
          metamodel: 'cascadia',
          isCurrent: true,
          inDesignStructure: true,
          createdBy: user.id,
          modifiedBy: user.id,
        })
        .returning(),
    )

    await testDb.db.insert(parts).values({
      itemId: item.id,
      partType: options?.partType ?? 'Manufacture',
      trackingMode: 'none',
    })

    return item
  }

  async function insertDocument(options?: {
    designId?: string
    itemNumber?: string
    revision?: string
    state?: string
  }) {
    const masterId = randomUUID()
    return takeFirst(
      await testDb.db
        .insert(items)
        .values({
          masterId,
          itemNumber: options?.itemNumber ?? uniqueNumber('D'),
          revision: options?.revision ?? '-',
          itemType: 'Document',
          name: 'Test Document',
          state: options?.state ?? 'Draft',
          designId: options?.designId ?? sourceDesignId,
          usageOf: null,
          sysmlType: 'DocumentDefinition',
          metamodel: 'cascadia',
          isCurrent: true,
          inDesignStructure: true,
          createdBy: user.id,
          modifiedBy: user.id,
        })
        .returning(),
    )
  }

  async function insertBomEdge(sourceId: string, targetId: string) {
    return takeFirst(
      await testDb.db
        .insert(itemRelationships)
        .values({
          sourceId,
          targetId,
          relationshipType: 'BOM',
          quantity: '1.000',
          createdBy: user.id,
        })
        .returning(),
    )
  }

  describe('leaf move (no children)', () => {
    it('repoints design, preserves identity and re-anchors history', async () => {
      const item = await insertPart()
      const sourceMain = await BranchService.getMainBranch(sourceDesignId)

      // An initial commit on the source main simulates pre-move history.
      const initial = await CommitService.create(
        {
          branchId: sourceMain!.id,
          message: 'Part created',
          itemChanges: [{ itemId: item.id, changeType: 'added' }],
        },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ commitId: initial.id })
        .where(eq(items.id, item.id))

      const result = await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
      )

      expect(result.commit.id).not.toBe(initial.id)
      expect(result.detachedRelationshipIds).toEqual([])

      const moved = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, item.id))
        .limit(1)
        .then((rows) => rows.at(0))

      // Identity is preserved; the design and the commit pointer move.
      expect(moved!.id).toBe(item.id)
      expect(moved!.masterId).toBe(item.masterId)
      expect(moved!.designId).toBe(targetDesignId)
      expect(moved!.inDesignStructure).toBe(true)
      expect(moved!.usageOf).toBeNull()
      expect(moved!.commitId).toBe(result.commit.id)

      // The transfer commit lives on the target's main branch, in the target
      // design, and records the designId change.
      const transferCommit = await testDb.db
        .select()
        .from(commits)
        .where(eq(commits.id, result.commit.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(transferCommit!.designId).toBe(targetDesignId)

      // One new item_version marks the moved item as modified.
      const version = await testDb.db
        .select()
        .from(itemVersions)
        .where(
          and(
            eq(itemVersions.commitId, result.commit.id),
            eq(itemVersions.itemId, item.id),
          ),
        )
        .limit(1)
        .then((rows) => rows.at(0))
      expect(version!.changeType).toBe('modified')

      // The full history is readable from the target design: the pre-move
      // commit (source-owned) and the transfer commit (target-owned).
      const history = await CommitService.getItemCommits(
        item.masterId,
        targetDesignId,
      )
      expect(history.map((h) => h.commit.id)).toContain(initial.id)
      expect(history.map((h) => h.commit.id)).toContain(result.commit.id)

      // A `designId` field change and an `item.updated` fact were recorded.
      const designIdChange = history
        .flatMap((h) => h.fieldChanges)
        .find((f) => f.fieldName === 'designId')
      expect(designIdChange).toBeDefined()
      expect(designIdChange!.newValue).toBe(targetDesignId)
      expect(designIdChange!.oldValue).toBe(sourceDesignId)

      const event = await testDb.db
        .select()
        .from(domainEvents)
        .where(eq(domainEvents.subjectId, item.id))
      expect(event.some((e) => e.type === 'item.updated')).toBe(true)
    })

    it('leaves vault files attached to the same item id', async () => {
      const item = await insertPart()
      await testDb.db.insert(vaultFiles).values({
        itemId: item.id,
        fileName: `${item.itemNumber}.dwg`,
        originalFileName: `${item.itemNumber}.dwg`,
        fileSize: 123,
        mimeType: 'application/acad',
        fileHash: 'a'.repeat(64),
        storageType: 'local',
        storagePath: `vault/${item.itemNumber}.dwg`,
        fileVersion: 1,
        uploadedBy: user.id,
      })

      await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
      )

      const files = await testDb.db
        .select({ id: vaultFiles.id, itemId: vaultFiles.itemId })
        .from(vaultFiles)
        .where(eq(vaultFiles.itemId, item.id))
      expect(files).toHaveLength(1)
      expect(files[0]!.itemId).toBe(item.id)
    })
  })

  describe('outgoing BOM children', () => {
    it('refuse: rejects when the item has outgoing BOM children', async () => {
      const parent = await insertPart()
      const child = await insertPart()
      await insertBomEdge(parent.id, child.id)

      await expect(
        DesignTransferService.moveDesign(
          parent.id,
          targetDesignId,
          'refuse',
          user.id,
        ),
      ).rejects.toThrow(ValidationError)

      await expect(
        DesignTransferService.moveDesign(
          parent.id,
          targetDesignId,
          'refuse',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_HAS_CHILDREN' }),
        ]),
      })

      // The edge and the item's design are untouched.
      const edges = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.sourceId, parent.id))
      expect(edges).toHaveLength(1)
      const still = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, parent.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(still!.designId).toBe(sourceDesignId)
    })

    it('detach: deletes outgoing BOM edges, children unchanged', async () => {
      const parent = await insertPart()
      const child = await insertPart()
      const edge = await insertBomEdge(parent.id, child.id)

      const result = await DesignTransferService.moveDesign(
        parent.id,
        targetDesignId,
        'detach',
        user.id,
      )

      expect(result.detachedRelationshipIds).toContain(edge.id)

      // The edge is gone; the child is untouched and still in the source
      // design with the same identity.
      const edges = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.id, edge.id))
      expect(edges).toHaveLength(0)

      const childRow = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, child.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(childRow!.designId).toBe(sourceDesignId)

      // The move commit records the detached BOM line as a field change.
      const history = await CommitService.getItemCommits(
        parent.masterId,
        targetDesignId,
      )
      const bomRemoved = history
        .flatMap((h) => h.fieldChanges)
        .find((f) => f.fieldName === 'bom_removed')
      expect(bomRemoved).toBeDefined()

      // Without an explicit partType the part's type is unchanged, and no
      // partType field change rides the transfer commit.
      const partRow = await testDb.db
        .select({ partType: parts.partType })
        .from(parts)
        .where(eq(parts.itemId, parent.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(partRow!.partType).toBe('Manufacture')

      const partTypeChange = history
        .flatMap((h) => h.fieldChanges)
        .find((f) => f.fieldName === 'partType')
      expect(partTypeChange).toBeUndefined()
    })
  })

  describe('partType', () => {
    it('leaves partType unchanged (no field change) without an explicit partType, into a Library design', async () => {
      const item = await insertPart()
      const result = await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
      )

      const partRow = await testDb.db
        .select({ partType: parts.partType })
        .from(parts)
        .where(eq(parts.itemId, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(partRow!.partType).toBe('Manufacture')

      // The returned item (re-read after the move) carries the unchanged partType.
      const returned = result.item as unknown as { partType?: string }
      expect(returned.partType).toBe('Manufacture')

      // No partType field change was recorded.
      const history = await CommitService.getItemCommits(
        item.masterId,
        targetDesignId,
      )
      expect(
        history
          .flatMap((h) => h.fieldChanges)
          .some((f) => f.fieldName === 'partType'),
      ).toBe(false)
    })

    it('applies an explicit partType and records the change', async () => {
      const item = await insertPart()
      const result = await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
        'Purchase',
      )

      const partRow = await testDb.db
        .select({ partType: parts.partType })
        .from(parts)
        .where(eq(parts.itemId, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(partRow!.partType).toBe('Purchase')

      const returned = result.item as unknown as { partType?: string }
      expect(returned.partType).toBe('Purchase')

      const history = await CommitService.getItemCommits(
        item.masterId,
        targetDesignId,
      )
      const change = history
        .flatMap((h) => h.fieldChanges)
        .find((f) => f.fieldName === 'partType')
      expect(change).toBeDefined()
      expect(change!.oldValue).toBe('Manufacture')
      expect(change!.newValue).toBe('Purchase')
    })

    it('records no partType change when the supplied value equals the current one', async () => {
      const item = await insertPart({ partType: 'Purchase' })

      await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
        'Purchase',
      )

      const partRow = await testDb.db
        .select({ partType: parts.partType })
        .from(parts)
        .where(eq(parts.itemId, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(partRow!.partType).toBe('Purchase')

      const history = await CommitService.getItemCommits(
        item.masterId,
        targetDesignId,
      )
      expect(
        history
          .flatMap((h) => h.fieldChanges)
          .some((f) => f.fieldName === 'partType'),
      ).toBe(false)
    })

    it('rejects an explicit partType for a non-Part item', async () => {
      const document = await insertDocument()

      await expect(
        DesignTransferService.moveDesign(
          document.id,
          targetDesignId,
          'detach',
          user.id,
          'Purchase',
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_PART_TYPE_NOT_PART' }),
        ]),
      })

      // Nothing changed.
      const still = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, document.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(still!.designId).toBe(sourceDesignId)
    })

    it('preserves partType when moving to a non-Library design', async () => {
      const otherEngineering = await DesignService.create(
        {
          programId,
          name: 'Other Engineering',
          code: `ENG-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const item = await insertPart()

      await DesignTransferService.moveDesign(
        item.id,
        otherEngineering.id,
        'detach',
        user.id,
      )

      const partRow = await testDb.db
        .select({ partType: parts.partType })
        .from(parts)
        .where(eq(parts.itemId, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(partRow!.partType).toBe('Manufacture')

      const history = await CommitService.getItemCommits(
        item.masterId,
        otherEngineering.id,
      )
      expect(
        history
          .flatMap((h) => h.fieldChanges)
          .some((f) => f.fieldName === 'partType'),
      ).toBe(false)
    })
  })

  describe('tag baselines', () => {
    it('refuses a move when a source-design tag includes the item', async () => {
      const item = await insertPart()
      const sourceMain = await BranchService.getMainBranch(sourceDesignId)
      await CommitService.create(
        {
          branchId: sourceMain!.id,
          message: 'Part created',
          itemChanges: [{ itemId: item.id, changeType: 'added' }],
        },
        user.id,
      )
      await DesignService.createTag(
        sourceDesignId,
        { name: 'baseline-v1', tagType: 'baseline' },
        user.id,
      )

      await expect(
        DesignTransferService.moveDesign(
          item.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_TAG_INCLUDES_ITEM' }),
        ]),
      })

      // Nothing was written: the item still lives in the source design.
      const still = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(still!.designId).toBe(sourceDesignId)
    })

    it('does not block a source-design tag whose baseline predates the item', async () => {
      const sourceMain = await BranchService.getMainBranch(sourceDesignId)
      // An empty baseline committed before the item existed: the tag's commit
      // ancestry does not include the item, so the tag must not block.
      await CommitService.create(
        {
          branchId: sourceMain!.id,
          message: 'empty baseline',
          itemChanges: [],
        },
        user.id,
      )
      await DesignService.createTag(
        sourceDesignId,
        { name: 'empty-baseline', tagType: 'baseline' },
        user.id,
      )

      const item = await insertPart()
      await CommitService.create(
        {
          branchId: sourceMain!.id,
          message: 'Part created',
          itemChanges: [{ itemId: item.id, changeType: 'added' }],
        },
        user.id,
      )

      const result = await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
      )
      expect(result.commit.id).toBeTruthy()

      const moved = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(moved!.designId).toBe(targetDesignId)
    })

    it('does not block a tag on another design', async () => {
      const otherDesign = await DesignService.create(
        {
          programId,
          name: 'Tagged Design',
          code: `TAG-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const otherMain = await BranchService.getMainBranch(otherDesign.id)
      const otherItem = await insertPart({ designId: otherDesign.id })
      await CommitService.create(
        {
          branchId: otherMain!.id,
          message: 'Other part created',
          itemChanges: [{ itemId: otherItem.id, changeType: 'added' }],
        },
        user.id,
      )
      await DesignService.createTag(
        otherDesign.id,
        { name: 'other-baseline', tagType: 'baseline' },
        user.id,
      )

      const item = await insertPart()
      const result = await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
      )
      expect(result.commit.id).toBeTruthy()

      const moved = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, item.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(moved!.designId).toBe(targetDesignId)
    })
  })

  describe('refusals', () => {
    it('refuses a usage copy (usage_of set)', async () => {
      const definition = await insertPart()
      const usage = await insertPart({ usageOf: definition.id })

      await expect(
        DesignTransferService.moveDesign(
          usage.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_NOT_DEFINITION' }),
        ]),
      })
    })

    it('refuses a released item', async () => {
      const item = await insertPart({ state: 'Released' })

      await expect(
        DesignTransferService.moveDesign(
          item.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toThrow(BranchProtectionError)
    })

    it('refuses an item checked out by another user', async () => {
      const otherUser = await insertTestUser(testDb.db)
      const item = await insertPart()
      const sourceMain = await BranchService.getMainBranch(sourceDesignId)
      await testDb.db.insert(branchItems).values({
        branchId: sourceMain!.id,
        itemMasterId: item.masterId,
        currentItemId: item.id,
        checkedOutBy: otherUser.id,
      })

      await expect(
        DesignTransferService.moveDesign(
          item.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toThrow(ResourceLockedError)
    })

    it('refuses an item tracked on a live non-main branch', async () => {
      const item = await insertPart()
      const branch = takeFirst(
        await testDb.db
          .insert(branches)
          .values({
            designId: sourceDesignId,
            name: `workspace/${uniqueNumber('ws')}`,
            branchType: 'workspace',
          })
          .returning(),
      )
      await testDb.db.insert(branchItems).values({
        branchId: branch.id,
        itemMasterId: item.masterId,
        currentItemId: item.id,
        changeType: 'added',
      })

      await expect(
        DesignTransferService.moveDesign(
          item.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_ITEM_ON_BRANCH' }),
        ]),
      })
    })

    it('refuses a definition that has usage copies', async () => {
      const definition = await insertPart()
      await insertPart({ usageOf: definition.id })

      await expect(
        DesignTransferService.moveDesign(
          definition.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_HAS_USAGES' }),
        ]),
      })
    })

    it('refuses a move when an outgoing BOM child is checked out (detach)', async () => {
      const otherUser = await insertTestUser(testDb.db)
      const parent = await insertPart()
      const child = await insertPart()
      const edge = await insertBomEdge(parent.id, child.id)

      // The child is checked out by another user (on the source main branch).
      const sourceMain = await BranchService.getMainBranch(sourceDesignId)
      await testDb.db.insert(branchItems).values({
        branchId: sourceMain!.id,
        itemMasterId: child.masterId,
        currentItemId: child.id,
        checkedOutBy: otherUser.id,
      })

      await expect(
        DesignTransferService.moveDesign(
          parent.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toThrow(ResourceLockedError)

      // Parent, item and edge are all untouched.
      const parentRow = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, parent.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(parentRow!.designId).toBe(sourceDesignId)

      const edgeRow = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.id, edge.id))
      expect(edgeRow).toHaveLength(1)
    })

    it('refuses a number collision in the target design', async () => {
      const number = uniqueNumber()
      // A distinct item with the same number/revision/type already in the
      // target design, so moving the source item with the same number collides.
      await insertPart({ designId: targetDesignId, itemNumber: number })
      const source = await insertPart({ itemNumber: number })

      await expect(
        DesignTransferService.moveDesign(
          source.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toThrow(ConflictError)
    })

    it('refuses a cross-program move', async () => {
      const otherProgram = takeFirst(
        await testDb.db
          .insert(programs)
          .values({
            name: 'Other Program',
            code: `OP-${Date.now()}`,
            createdBy: user.id,
          })
          .returning(),
      )
      const otherDesign = await DesignService.create(
        {
          programId: otherProgram.id,
          name: 'Other Library',
          code: `OLIB-${Date.now()}`,
          designType: 'Library',
        },
        user.id,
      )

      const item = await insertPart()

      await expect(
        DesignTransferService.moveDesign(
          item.id,
          otherDesign.id,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_CROSS_PROGRAM' }),
        ]),
      })
    })

    it('rolls back atomically when the transfer commit cannot be written', async () => {
      // A parent with a child edge: a detach is part of the move, so a failure
      // after the detach must restore the edge and the design together.
      const parent = await insertPart()
      const child = await insertPart()
      const edge = await insertBomEdge(parent.id, child.id)

      // Lock the target main branch so the transfer commit is refused inside
      // the transaction, after the detach has already run.
      const targetMain = await BranchService.getMainBranch(targetDesignId)
      await testDb.db
        .update(branches)
        .set({ isLocked: true })
        .where(eq(branches.id, targetMain!.id))

      await expect(
        DesignTransferService.moveDesign(
          parent.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toThrow()

      // The design repoint and the edge detach both rolled back.
      const still = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, parent.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(still!.designId).toBe(sourceDesignId)

      const edgeStillThere = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.id, edge.id))
      expect(edgeStillThere).toHaveLength(1)
    })
  })

  describe('used-in-an-assembly (incoming BOM)', () => {
    it('allows a used child to move into a Library design and retains the incoming edge', async () => {
      const parent = await insertPart()
      const child = await insertPart()
      const edge = await insertBomEdge(parent.id, child.id)

      await DesignTransferService.moveDesign(
        child.id,
        targetDesignId,
        'detach',
        user.id,
      )

      const childRow = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, child.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(childRow!.designId).toBe(targetDesignId)

      // The parent's line still points at the same child item id.
      const edgeRow = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.id, edge.id))
      expect(edgeRow).toHaveLength(1)
      expect(edgeRow[0]!.sourceId).toBe(parent.id)
      expect(edgeRow[0]!.targetId).toBe(child.id)
    })

    it('refuses a used child moved to a non-Library design whose parent is out of scope', async () => {
      const otherEngineering = await DesignService.create(
        {
          programId,
          name: 'Other Engineering',
          code: `OE-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const parent = await insertPart()
      const child = await insertPart()
      const edge = await insertBomEdge(parent.id, child.id)

      await expect(
        DesignTransferService.moveDesign(
          child.id,
          otherEngineering.id,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ code: 'MOVE_DESIGN_PARENT_OUT_OF_SCOPE' }),
        ]),
      })

      // Nothing changed.
      const childRow = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, child.id))
        .limit(1)
        .then((rows) => rows.at(0))
      expect(childRow!.designId).toBe(sourceDesignId)

      const edgeRow = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.id, edge.id))
      expect(edgeRow).toHaveLength(1)
    })
  })

  describe('cross-design references', () => {
    it('retains a reference and re-points sourceDesignId to the new design', async () => {
      const referencingDesign = await DesignService.create(
        {
          programId,
          name: 'Referencing Design',
          code: `REF-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const item = await insertPart()
      await testDb.db.insert(designCrossReferences).values({
        referencingDesignId: referencingDesign.id,
        referencedItemId: item.id,
        sourceDesignId: sourceDesignId,
        createdBy: user.id,
      })

      await DesignTransferService.moveDesign(
        item.id,
        targetDesignId,
        'detach',
        user.id,
      )

      const refs = await testDb.db
        .select()
        .from(designCrossReferences)
        .where(eq(designCrossReferences.referencedItemId, item.id))
      expect(refs).toHaveLength(1)
      expect(refs[0]!.referencingDesignId).toBe(referencingDesign.id)
      expect(refs[0]!.sourceDesignId).toBe(targetDesignId)
    })

    it('refuses when the target design already references the item', async () => {
      const item = await insertPart()
      await testDb.db.insert(designCrossReferences).values({
        referencingDesignId: targetDesignId,
        referencedItemId: item.id,
        sourceDesignId: sourceDesignId,
        createdBy: user.id,
      })

      await expect(
        DesignTransferService.moveDesign(
          item.id,
          targetDesignId,
          'detach',
          user.id,
        ),
      ).rejects.toMatchObject({
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({
            code: 'MOVE_DESIGN_REFERENCE_SAME_DESIGN',
          }),
        ]),
      })
    })
  })
})
