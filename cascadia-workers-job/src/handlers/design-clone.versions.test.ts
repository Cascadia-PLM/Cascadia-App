// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A clone is the design as main shows it.
 *
 * Gate 1. An item is one row per version: the revisions main has moved past,
 * and the copy each change order works on, stand beside the one main shows,
 * with lines and files of their own. The clone used to read the lines of all
 * of them and keep whichever came first, so a removed line came back, an old
 * quantity won over the released one, and what somebody was still editing on a
 * change order was in the new design as if it had been released.
 *
 * Every history below is made the way a person makes it, through the services;
 * see `structure-scenario.ts`. Items go by name, and a line reads as a string.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/design-clone.versions.test.ts
 */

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
import { alias } from 'drizzle-orm/pg-core'
import { TestDatabase } from '@test/helpers/db'
import { seedStandardPartLifecycle } from '@test/fixtures/lifecycles'
import { saveBesideDraft } from '@test/fixtures/second-draft'
import {
  StructureScenario,
  describeLine,
} from '@test/fixtures/structure-scenario'
import {
  cadFileStructures,
  designCrossReferences,
  designs,
  documents,
  itemRelationships,
  items,
  software,
  tasks,
  vaultFiles,
} from '@cascadia/api/db/schema'
import { takeFirst } from '@cascadia/api/db/take-first'
import { ItemTypeRegistry } from '@cascadia/api/items/registry'
import { ChangeOrderService } from '@cascadia/api/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@cascadia/api/items/services/ItemRelationshipService'
import { ItemService } from '@cascadia/api/items/services/ItemService'
import { BranchService } from '@cascadia/api/services/BranchService'
import { ChangeOrderMergeService } from '@cascadia/api/services/ChangeOrderMergeService'
import { CheckoutService } from '@cascadia/api/services/CheckoutService'
import { CrossDesignReferenceService } from '@cascadia/api/services/CrossDesignReferenceService'
import { DesignService } from '@cascadia/api/services/DesignService'
import { DesignTransferService } from '@cascadia/api/services/DesignTransferService'
import { UsageService } from '@cascadia/api/services/UsageService'
import { VersionResolver } from '@cascadia/api/services/VersionResolver'
import { cloneDesignHandler } from './design-clone'
import type { LineRow, Order } from '@test/fixtures/structure-scenario'
import type { CloneDesignResult } from '@cascadia/api/jobs/definitions/design/types'
import type { JobContext } from '@cascadia/api/jobs/types'
import type { Part } from '@cascadia/commons/items/types/part'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import '@cascadia/api/items/registerItemTypes.server'

const parentItems = alias(items, 'parent')

describe('a clone of a design whose items have several versions', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    await s.start()
    for (const name of ['ASM', 'BOLT', 'NUT', 'PLATE']) await s.part(name)
    await s.document('SPEC')
    await s.addOnMain('ASM', { to: 'BOLT', quantity: '2', findNumber: 10 })
    await s.addOnMain('ASM', { to: 'NUT', quantity: '3' })
    await s.addOnMain('ASM', { to: 'SPEC', type: 'Reference' })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** The lines the assembly is made with. */
  const MADE = [
    'ASM: BOM BOLT, qty 2, find 10',
    'ASM: BOM NUT, qty 3',
    'ASM: Reference SPEC',
  ]
  /** And those `rework` leaves it with: one changed, two removed, one added. */
  const REWORKED = ['ASM: BOM BOLT, qty 5, find 10', 'ASM: BOM PLATE, qty 7']

  async function rework(order: Order): Promise<void> {
    await s.lock(order, 'ASM')
    await s.lock(order, 'PLATE')
    await s.change(order, 'ASM', { to: 'BOLT' }, { quantity: '5' })
    await s.remove(order, 'ASM', { to: 'NUT' })
    await s.remove(order, 'ASM', { to: 'SPEC', type: 'Reference' })
    await s.addOwn(order, 'ASM', { to: 'PLATE', quantity: '7' })
  }

  /**
   * `meanwhile` is what somebody does once the job has read the source, or
   * once it has copied the items.
   */
  async function clone(
    meanwhile?: () => Promise<unknown>,
    when: 'items read' | 'items copied' = 'items read',
  ): Promise<CloneDesignResult> {
    const quiet = () => Promise.resolve()
    let todo = meanwhile
    const context: JobContext = {
      jobId: randomUUID(),
      attempt: 1,
      updateProgress: async (percent) => {
        if (percent < (when === 'items read' ? 15 : 75)) return
        const now = todo
        todo = undefined
        await now?.()
      },
      log: {
        debug: quiet,
        info: quiet,
        warn: quiet,
        error: quiet,
      },
      signal: new AbortController().signal,
    }
    return cloneDesignHandler.execute(
      {
        sourceDesignId: s.designId,
        targetCode: `CLONE-${randomUUID().slice(0, 8).toUpperCase()}`,
        targetName: 'Clone',
        userId: s.user.id,
      },
      context,
    )
  }

  /** Every line of a design, whatever item owns it. */
  async function linesIn(designId: string): Promise<Array<string>> {
    const parent = alias(items, 'parent')
    const child = alias(items, 'child')
    const rows = await testDb.db
      .select({ line: itemRelationships, parent, child })
      .from(itemRelationships)
      .innerJoin(parent, eq(parent.id, itemRelationships.sourceId))
      .innerJoin(child, eq(child.id, itemRelationships.targetId))
      .where(eq(parent.designId, designId))
    return rows
      .map(({ line, parent: from, child: to }) => {
        const where =
          to.designId === designId
            ? ''
            : to.designId === s.designId
              ? ' of the source'
              : ' of another design'
        return `${from.name}: ${describeLine(`${to.name}${where}`, { ...line, type: line.relationshipType })}`
      })
      .sort()
  }

  const linesOfClone = async () => linesIn((await clone()).designId)

  it('has the lines of drafts nobody has touched', async () => {
    // The same child in the same place of two assemblies is two lines
    await s.addOnMain('PLATE', { to: 'BOLT', quantity: '2', findNumber: 10 })
    expect(await linesOfClone()).toEqual([
      ...MADE,
      'PLATE: BOM BOLT, qty 2, find 10',
    ])
  })

  it('has every item in its history', async () => {
    const { designId } = await clone()
    const main = await BranchService.getMainBranch(designId)
    const atHead = await VersionResolver.getItemsAtCommit(main!.headCommitId!)
    expect(atHead.items.map(({ name }) => name).sort()).toEqual([
      'ASM',
      'BOLT',
      'NUT',
      'PLATE',
      'SPEC',
    ])
  })

  it('has the released revision’s lines, not those it replaced', async () => {
    await s.releaseAll()
    const order = await s.order('Rework')
    await rework(order)
    await s.release(order)

    expect(await linesOfClone()).toEqual(REWORKED)
  })

  it.each([
    ['a released assembly', true],
    ['a draft', false],
  ])(
    'has nothing of what a change order is doing to %s, open or cancelled',
    async (_what, released) => {
      if (released) await s.releaseAll()
      const order = await s.order('Rework')
      await rework(order)
      expect(await linesOfClone()).toEqual(MADE)

      await ChangeOrderService.cancel(order.id, s.user.id)
      expect(await linesOfClone()).toEqual(MADE)
    },
  )

  it('has its own copy of a child that was revised after the assembly', async () => {
    await s.releaseAll()
    const order = await s.order('New bolt')
    await s.open(order, 'BOLT')
    await s.edit(order, 'BOLT', { description: 'longer' })
    await s.release(order)

    expect(await linesOfClone()).toEqual(MADE)
  })

  it('leaves out a line to an item main no longer has, and says so', async () => {
    await s.releaseAll()
    const order = await s.order('No more bolts')
    await s.open(order, 'BOLT')
    await CheckoutService.deleteOnBranch(
      s.item('BOLT').masterId,
      order.branchId,
      'No more bolts',
      s.user.id,
    )
    await s.release(order)

    const { designId, relationshipsLeftOut } = await clone()
    expect(await linesIn(designId)).toEqual(MADE.slice(1))
    expect(relationshipsLeftOut).toHaveLength(1)
    expect(relationshipsLeftOut![0]).toContain(s.item('BOLT').itemNumber)
  })

  /** A draft in a library, on the assembly's bill of material four times. */
  async function libraryScrew() {
    const library = await DesignService.create(
      {
        name: 'Library',
        code: `LIB-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType: 'Library',
      },
      s.user.id,
    )
    const part: Part = {
      itemType: 'Part',
      itemNumber: `SCREW-${library.code}`,
      name: 'SCREW',
      revision: '-',
      designId: library.id,
      partType: 'Purchase',
    }
    const screw = await ItemService.create('Part', part, s.user.id)
    await ItemRelationshipService.addRelationship(
      s.item('ASM').id,
      screw.id!,
      'BOM',
      s.user.id,
      { quantity: '4' },
    )
    return { libraryId: library.id, id: screw.id!, masterId: screw.masterId! }
  }
  const WITH_SCREW = [...MADE, 'ASM: BOM SCREW of another design, qty 4'].sort()

  it('goes on naming the library part itself', async () => {
    await libraryScrew()
    expect(await linesOfClone()).toEqual(WITH_SCREW)
  })

  /**
   * Release it on a change order that edited it, so that its main gets a
   * version of its own and the draft is one nobody uses any more.
   */
  async function releaseScrew(
    screw: { libraryId: string; id: string },
    changeAction: 'release' | 'revise' = 'release',
  ) {
    const order = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'First screws' },
      [screw.libraryId],
      s.user.id,
    )
    await ChangeOrderService.addAffectedItem(
      order.id!,
      { affectedItemId: screw.id, changeAction },
      s.user.id,
    )
    const { branchItem } = await ChangeOrderService.checkoutItem(
      order.id!,
      screw.id,
      s.user.id,
    )
    await ItemService.update<Part>(
      branchItem.currentItemId!,
      { description: 'M4' },
      s.user.id,
    )
    await ChangeOrderMergeService.merge(order.id!, s.user.id)
  }

  it.each([
    ['', false],
    [', and the source’s line taken off', true],
  ])(
    'names the version a library part was released as while the job ran%s',
    async (_what, isTakenOff) => {
      const screw = await libraryScrew()
      await refersTo(screw)

      const { designId } = await clone(async () => {
        if (isTakenOff) {
          const lines = await s.rows(s.item('ASM').id)
          const { id } = lines.find((line) => line.targetId === screw.id)!
          await ItemRelationshipService.removeRelationship(id, s.user.id)
        }
        await releaseScrew(screw)
      })

      expect(await linesIn(designId)).toEqual(WITH_SCREW)
      const [named] = await versionsNamed(designId, screw)
      expect(named!.revision).toBe('A')
      expect(named!.id).not.toBe(screw.id)
      expect(await referencesOf(designId)).toEqual([named!.id])
    },
  )

  /** The versions of an item the lines of a design name. */
  const versionsNamed = (designId: string, item: { masterId: string }) =>
    testDb.db
      .select({ id: items.id, revision: items.revision })
      .from(itemRelationships)
      .innerJoin(parentItems, eq(parentItems.id, itemRelationships.sourceId))
      .innerJoin(items, eq(items.id, itemRelationships.targetId))
      .where(
        and(
          eq(parentItems.designId, designId),
          eq(items.masterId, item.masterId),
        ),
      )
      .orderBy(items.revision)

  it('goes on naming the revision of a library part its source names, whatever comes after', async () => {
    const screw = await libraryScrew()
    await releaseScrew(screw)
    const [released] = await versionsNamed(s.designId, screw)
    // Before a first release moved the lines that name the draft, they stayed
    await testDb.db.insert(itemRelationships).values({
      sourceId: s.item('ASM').id,
      targetId: screw.id,
      relationshipType: 'BOM',
      quantity: '5',
      createdBy: s.user.id,
    })
    const before = await versionsNamed(s.designId, screw)
    expect(before.map(({ id }) => id)).toEqual([screw.id, released!.id])

    const { designId } = await clone(() =>
      releaseScrew({ ...screw, id: released!.id }, 'revise'),
    )

    expect(await versionsNamed(designId, screw)).toEqual(before)
    const current = await testDb.db
      .select({ revision: items.revision })
      .from(items)
      .where(and(eq(items.masterId, screw.masterId), eq(items.isCurrent, true)))
    expect(current).toEqual([{ revision: 'B' }])
  })

  /** Show a library part on the source's structure page, under no assembly. */
  const refersTo = (part: { id: string }) =>
    CrossDesignReferenceService.createReference(
      {
        referencingDesignId: s.designId,
        referencedItemId: part.id,
      },
      s.user.id,
    )

  async function referencesOf(designId: string): Promise<Array<string>> {
    const rows = await testDb.db
      .select({ itemId: designCrossReferences.referencedItemId })
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencingDesignId, designId))
    return rows.map(({ itemId }) => itemId)
  }

  it('goes on naming a library part the source is given its own copy of while the job runs', async () => {
    const screw = await libraryScrew()
    const lines = await s.rows(s.item('ASM').id)
    const onlyListed = await libraryScrew()
    const [listed] = (await s.rows(s.item('ASM').id)).filter(
      ({ targetId }) => targetId === onlyListed.id,
    )
    await ItemRelationshipService.removeRelationship(listed!.id, s.user.id)
    const reference = await refersTo(onlyListed)
    const before = await linesIn(s.designId)

    const { designId } = await clone(async () => {
      await UsageService.pullInChain(
        {
          designId: s.designId,
          itemIds: [screw.id],
          parentLineId: lines.find(({ targetId }) => targetId === screw.id)!.id,
        },
        s.user.id,
      )
      await UsageService.pullInChain(
        {
          designId: s.designId,
          itemIds: [onlyListed.id],
          referenceId: reference.id,
        },
        s.user.id,
      )
    }, 'items copied')

    expect(await linesIn(s.designId)).not.toEqual(before)
    expect(await linesIn(designId)).toEqual(before)
    expect(await referencesOf(s.designId)).toEqual([])
    expect(await referencesOf(designId)).toEqual([onlyListed.id])
  })

  it('does without a library part that was deleted while the job ran', async () => {
    const screw = await libraryScrew()
    const { designId } = await clone(() =>
      testDb.db.delete(items).where(eq(items.id, screw.id)),
    )
    expect(await linesIn(designId)).toEqual(MADE)
  })

  it('has the lines the assembly had when the job began', async () => {
    const screw = await libraryScrew()
    const edited = async () => {
      for (const { id } of await s.rows(s.item('ASM').id)) {
        await ItemRelationshipService.updateRelationship(id, s.user.id, {
          quantity: '99',
        })
      }
    }
    // As a connector does that sends the whole bill of material again
    const rebuilt = async () => {
      await ItemRelationshipService.addRelationshipBatch(
        [screw.id, s.item('BOLT').id].map((targetId) => ({
          sourceId: s.item('ASM').id,
          targetId,
          relationshipType: 'BOM',
          userId: s.user.id,
          data: { quantity: '98' },
        })),
        { replaceExisting: true },
      )
    }
    for (const meanwhile of [edited, rebuilt]) {
      const before = await linesIn(s.designId)
      expect(await linesIn((await clone(meanwhile)).designId)).toEqual(before)
      expect(await linesIn(s.designId)).not.toEqual(before)
    }
  })

  it('fails, to be tried again, when an item of the source is deleted while the job runs', async () => {
    await s.part('SPARE')
    const screw = await libraryScrew()
    await refersTo(screw)
    await expect(
      clone(() => ItemService.delete(s.item('SPARE').id, s.user.id)),
    ).rejects.toThrow(s.item('SPARE').itemNumber)

    // A reference keeps a part from being deleted, and nobody sees this one
    const referring = await testDb.db
      .select({ designId: designCrossReferences.referencingDesignId })
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencedItemId, screw.id))
    expect(referring).toEqual([{ designId: s.designId }])
  })

  it('leaves nothing behind that counts elsewhere, however far it had got when it failed', async () => {
    await s.make('Task', 'JOB')
    const subtasks = Array.from({ length: 55 }, (_, i) => `SUBTASK ${i}`)
    for (const name of subtasks) {
      await s.make('Task', name, { parentTaskId: s.item('JOB').id })
    }
    const last = s.item(subtasks.at(-1)!)
    await expect(
      clone(() => ItemService.delete(last.id, s.user.id)),
    ).rejects.toThrow(last.itemNumber)
    const lost = new Error('Connection lost')
    let added: { id?: string } | undefined
    await expect(
      clone(async () => {
        // Somebody works in the new design already. That is not the clone's.
        const found = await testDb.db
          .select({ id: designs.id })
          .from(designs)
          .where(
            and(
              eq(designs.cloneSourceDesignId, s.designId),
              eq(designs.isArchived, false),
            ),
          )
        added = await ItemService.create(
          'Part',
          {
            designId: takeFirst(found, 'the clone').id,
            itemNumber: 'ADDED',
            name: 'Added',
          } as Part,
          s.user.id,
        )
        throw lost
      }, 'items copied'),
    ).rejects.toBe(lost)

    // The search finds the items of an archived design, one with copies cannot
    // be moved, and one that a task names cannot be deleted
    const failed = await testDb.db
      .select({ item: items.id })
      .from(designs)
      .leftJoin(items, eq(items.designId, designs.id))
      .where(eq(designs.cloneSourceDesignId, s.designId))
    expect(failed.map(({ item }) => item).sort()).toEqual(
      [null, added!.id].sort(),
    )
    expect((await clone()).itemsCloned).toBe(5 + 1 + 54)
  })

  const anotherDesign = (designType: 'Engineering' | 'Library') =>
    DesignService.create(
      {
        programId: s.programId,
        name: 'Another',
        code: `OTHER-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType,
      },
      s.user.id,
    )

  /**
   * Take a draft for editing on its design's main and give it back. Where an
   * earlier version of the application saved it in between, main has a second
   * row of it, and the lines go on naming the first.
   */
  async function editOnMain(
    { id, masterId }: { id: string; masterId: string },
    designId: string,
    save: boolean,
  ): Promise<string> {
    if (save) return saveBesideDraft(id, 'longer', s.user.id)
    const main = await BranchService.getMainBranch(designId)
    const branch = { branchId: main!.id, itemMasterId: masterId }
    await CheckoutService.checkout(branch, s.user.id)
    await CheckoutService.checkin(masterId, main!.id, s.user.id)
    return id
  }

  it('names both versions of a library draft its source lists, and the release of the one in use', async () => {
    const screw = await libraryScrew()
    const edited = await editOnMain(screw, screw.libraryId, true)
    await ItemRelationshipService.addRelationship(
      s.item('ASM').id,
      edited,
      'BOM',
      s.user.id,
      { quantity: '6' },
    )
    const before = await versionsNamed(s.designId, screw)
    expect(before.map(({ id }) => id).sort()).toEqual([screw.id, edited].sort())

    const { designId } = await clone()
    expect(await versionsNamed(designId, screw)).toEqual(before)

    const during = await clone(() => releaseScrew({ ...screw, id: edited }))
    const [first, second] = await versionsNamed(during.designId, screw)
    expect(first).toEqual({ id: screw.id, revision: '-' })
    expect(second!.revision).toBe('A')
  })

  it('names the version a part was released as in the design it was moved to while the job ran', async () => {
    const { id, masterId } = s.item('NUT')
    const from = await anotherDesign('Library')
    const to = await anotherDesign('Library')
    await DesignTransferService.moveDesign(id, from.id, 'refuse', s.user.id)

    const { designId } = await clone(async () => {
      await DesignTransferService.moveDesign(id, to.id, 'refuse', s.user.id)
      await releaseScrew({ libraryId: to.id, id })
    })

    const named = await versionsNamed(designId, { masterId })
    expect(named.map(({ revision }) => revision)).toEqual(['A'])
  })

  it.each([
    ['where it is now', false],
    ['where it is now, by the version it has there', true],
  ])(
    'names an item that has moved to another design %s',
    async (_what, save) => {
      const moved = await editOnMain(s.item('BOLT'), s.designId, save)
      const library = await anotherDesign('Library')
      await DesignTransferService.moveDesign(
        moved,
        library.id,
        'refuse',
        s.user.id,
      )
      // The number is free again, if no earlier version has it
      if (!save) await s.part('BOLT')

      const { designId, itemsCloned, relationshipsLeftOut } = await clone()
      expect(itemsCloned).toBe(save ? 4 : 5)
      expect(await linesIn(designId)).toEqual([
        'ASM: BOM BOLT of another design, qty 2, find 10',
        ...MADE.slice(1),
      ])
      expect(relationshipsLeftOut).toEqual([])
      const [line] = await testDb.db
        .select({ targetId: itemRelationships.targetId })
        .from(itemRelationships)
        .innerJoin(parentItems, eq(parentItems.id, itemRelationships.sourceId))
        .innerJoin(items, eq(items.id, itemRelationships.targetId))
        .where(and(eq(parentItems.designId, designId), eq(items.name, 'BOLT')))
      expect(line!.targetId).toBe(moved)
    },
  )

  it('has one line for an item that has moved and is listed by two versions', async () => {
    const moved = await editOnMain(s.item('BOLT'), s.designId, true)
    const library = await anotherDesign('Library')
    await DesignTransferService.moveDesign(
      moved,
      library.id,
      'refuse',
      s.user.id,
    )
    await ItemRelationshipService.addRelationship(
      s.item('ASM').id,
      moved,
      'BOM',
      s.user.id,
      { quantity: '9' },
    )

    const { designId, relationshipsLeftOut } = await clone()
    expect(await linesIn(designId)).toEqual([
      'ASM: BOM BOLT of another design, qty 9',
      ...MADE.slice(1),
    ])
    expect(relationshipsLeftOut).toHaveLength(1)
    expect(relationshipsLeftOut![0]).toContain('quantity 2')
  })

  it.each([
    ['', false],
    [' after its last edit', true],
  ])(
    'has its own copy of an item that was moved into the design%s',
    async (_when, save) => {
      const library = await anotherDesign('Library')
      const part: Part = {
        itemType: 'Part',
        itemNumber: `WASHER-${library.code}`,
        name: 'WASHER',
        revision: '-',
        designId: library.id,
        partType: 'Purchase',
      }
      const washer = await ItemService.create('Part', part, s.user.id)
      await ItemRelationshipService.addRelationship(
        s.item('ASM').id,
        washer.id!,
        'BOM',
        s.user.id,
        { quantity: '8' },
      )
      await DesignTransferService.moveDesign(
        await editOnMain(
          { id: washer.id!, masterId: washer.masterId! },
          library.id,
          save,
        ),
        s.designId,
        'refuse',
        s.user.id,
      )

      expect(await linesOfClone()).toEqual(
        [...MADE, 'ASM: BOM WASHER, qty 8'].sort(),
      )
    },
  )

  it('has all there is to a line but what it was derived from', async () => {
    const [bolt] = await s.rows(s.item('ASM').id)
    await testDb.db
      .update(itemRelationships)
      .set({
        relationshipType: 'BOM',
        quantity: '2.5',
        findNumber: 70,
        referenceDesignator: 'R1',
        metadata: { note: 'loctite' },
        option: { all: [{ family: 'size', values: ['l'] }] },
        targetMakeCode: 'MK2',
        isComposite: true,
        isDirected: false,
        multiplicityLower: 2,
        multiplicityUpper: 3,
        usageAttributes: { torque: 5 },
      })
      .where(eq(itemRelationships.id, bolt!.id))

    const { designId } = await clone()

    const inClone = await testDb.db
      .select({ line: itemRelationships })
      .from(itemRelationships)
      .innerJoin(items, eq(items.id, itemRelationships.sourceId))
      .where(eq(items.designId, designId))
    const rest = ({
      id: _id,
      sourceId: _sourceId,
      targetId: _targetId,
      createdAt: _createdAt,
      createdBy: _createdBy,
      modifiedAt: _modifiedAt,
      modifiedBy: _modifiedBy,
      ...said
    }: LineRow) => said
    expect(inClone.map(({ line }) => rest(line))).toEqual(
      expect.arrayContaining((await s.rows(s.item('ASM').id)).map(rest)),
    )

    await testDb.db
      .update(itemRelationships)
      .set({ relationshipType: 'DerivedFrom' })
      .where(eq(itemRelationships.id, bolt!.id))
    expect(await linesOfClone()).toHaveLength(MADE.length - 1)
  })

  it.each([
    ['says the same', { quantity: '2', findNumber: 10 }, 0],
    ['says something else', { quantity: '9', findNumber: 20 }, 1],
  ])(
    'keeps the line for main’s version of a child listed twice, when the one for an older version %s',
    async (_what, values, leftOut) => {
      await s.releaseAll()
      let order = await s.order('New bolt')
      await s.open(order, 'BOLT')
      await s.edit(order, 'BOLT', { description: 'longer' })
      await s.release(order)
      order = await s.order('More bolts')
      await s.open(order, 'ASM')
      await s.add(order, 'ASM', { to: 'BOLT', ...values })
      await s.release(order)
      expect(await s.linesOnMain('ASM')).toHaveLength(MADE.length + 1)

      const { designId, relationshipsCloned, relationshipsLeftOut } =
        await clone()
      expect(await linesIn(designId)).toEqual([
        `ASM: BOM BOLT, qty ${values.quantity}, find ${values.findNumber}`,
        ...MADE.slice(1),
      ])
      expect(relationshipsCloned).toBe(MADE.length)
      expect(relationshipsLeftOut).toHaveLength(leftOut)
      for (const line of relationshipsLeftOut!) {
        expect(line).toContain(s.item('ASM').itemNumber)
        expect(line).toContain('quantity 2')
      }
    },
  )

  it('hangs a subtask under the clone of its parent, and names the clone’s files', async () => {
    await s.make('Task', 'JOB')
    // More of them than the job writes at a time
    const subtasks = Array.from({ length: 55 }, (_, i) => `SUBTASK ${i}`)
    for (const name of subtasks) {
      await s.make('Task', name, { parentTaskId: s.item('JOB').id })
    }
    const build = await upload('firmware.bin', 'build')
    await buildsInto('FIRMWARE', build.id)
    const sheet = await upload('spec.pdf', 'sheet', {
      itemId: s.item('SPEC').id,
    })
    await documentShows(sheet.id)

    const { designId } = await clone()

    expect(await parentsOfTasks(designId)).toEqual(
      subtasks.map(() => ({ name: 'JOB', designId })),
    )
    expect(await artifactsIn(designId)).toEqual({ FIRMWARE: 'build' })
    expect(await fileOfDocument(designId)).toBe(
      (await filesIn(designId)).get('sheet')!.id,
    )
  })

  /** A software item whose build output is this file. */
  async function buildsInto(name: string, fileId: string): Promise<void> {
    await s.make('Software', name)
    await testDb.db
      .update(software)
      .set({ buildArtifactFileId: fileId })
      .where(eq(software.itemId, s.item(name).id))
  }

  /** The build output each software item names, by the hash of the file. */
  async function artifactsIn(designId: string) {
    const rows = await testDb.db
      .select({
        name: items.name,
        file: vaultFiles.fileHash,
        designId: parentItems.designId,
      })
      .from(software)
      .innerJoin(items, eq(items.id, software.itemId))
      .leftJoin(vaultFiles, eq(vaultFiles.id, software.buildArtifactFileId))
      .leftJoin(parentItems, eq(parentItems.id, vaultFiles.itemId))
      .where(eq(items.designId, designId))
    return Object.fromEntries(
      rows.map((row) => [
        row.name,
        row.file && row.designId !== designId
          ? `${row.file} of another design`
          : row.file,
      ]),
    )
  }

  const documentShows = (fileId: string) =>
    testDb.db
      .update(documents)
      .set({ fileId })
      .where(eq(documents.itemId, s.item('SPEC').id))

  async function fileOfDocument(designId: string): Promise<string | null> {
    const [document] = await testDb.db
      .select({ fileId: documents.fileId })
      .from(documents)
      .innerJoin(items, eq(items.id, documents.itemId))
      .where(eq(items.designId, designId))
    return document!.fileId
  }

  const parentsOfTasks = (designId: string) =>
    testDb.db
      .select({ name: parentItems.name, designId: parentItems.designId })
      .from(tasks)
      .innerJoin(items, eq(items.id, tasks.itemId))
      .innerJoin(parentItems, eq(parentItems.id, tasks.parentTaskId))
      .where(eq(items.designId, designId))

  it('goes on naming a task and a file that are not the source’s, and none that only the source has', async () => {
    const own = s.designId
    s.designId = (await anotherDesign('Engineering')).id
    await s.make('Task', 'MILESTONE')
    await s.document('STANDARD')
    const standard = await upload('iso.pdf', 'standard', {
      itemId: s.item('STANDARD').id,
    })
    const elsewhere = s.designId
    s.designId = own
    await s.make('Task', 'JOB', { parentTaskId: s.item('MILESTONE').id })
    await documentShows(standard.id)

    let { designId } = await clone()
    expect(await parentsOfTasks(designId)).toEqual([
      { name: 'MILESTONE', designId: elsewhere },
    ])
    expect(await fileOfDocument(designId)).toBe(standard.id)

    const gone = await upload('spec.pdf', 'gone', {
      itemId: s.item('SPEC').id,
      deletedAt: new Date(),
    })
    await documentShows(gone.id)
    designId = (await clone()).designId
    expect(await fileOfDocument(designId)).toBeNull()
  })

  it('names the clone of a task and of a file that were moved in after an edit', async () => {
    const own = s.designId
    const library = await anotherDesign('Library')
    s.designId = library.id
    await s.part('WASHER')
    await s.make('Task', 'MILESTONE')
    s.designId = own
    const drawing = await upload('washer.dwg', 'washer', {
      itemId: s.item('WASHER').id,
    })
    await buildsInto('FIRMWARE', drawing.id)
    await s.make('Task', 'JOB', { parentTaskId: s.item('MILESTONE').id })
    for (const name of ['WASHER', 'MILESTONE']) {
      await DesignTransferService.moveDesign(
        await editOnMain(s.item(name), library.id, true),
        own,
        'refuse',
        s.user.id,
      )
    }

    const { designId } = await clone()

    expect(await artifactsIn(designId)).toEqual({ FIRMWARE: 'washer' })
    expect(await parentsOfTasks(designId)).toEqual([
      { name: 'MILESTONE', designId },
    ])
  })

  it('names no task and no file of an item main no longer has', async () => {
    const sheet = await upload('spec.pdf', 'sheet', {
      itemId: s.item('SPEC').id,
    })
    await buildsInto('FIRMWARE', sheet.id)
    await s.make('Task', 'MILESTONE')
    await s.make('Task', 'JOB', { parentTaskId: s.item('MILESTONE').id })
    // As a release does with what a change order deleted
    for (const name of ['SPEC', 'MILESTONE']) {
      await testDb.db
        .update(items)
        .set({ isDeleted: true, isCurrent: false })
        .where(eq(items.id, s.item(name).id))
    }

    const { designId } = await clone()

    expect(await artifactsIn(designId)).toEqual({ FIRMWARE: null })
    expect(await parentsOfTasks(designId)).toEqual([])
  })

  it('names no file that was uploaded after the job read the source’s', async () => {
    const first = await upload('firmware.bin', 'first', {
      itemId: s.item('NUT').id,
    })
    await buildsInto('FIRMWARE', first.id)

    const { designId } = await clone(async () => {
      const next = await upload('firmware.bin', 'second')
      await testDb.db
        .update(software)
        .set({ buildArtifactFileId: next.id })
        .where(eq(software.itemId, s.item('FIRMWARE').id))
    })

    expect(await artifactsIn(s.designId)).toEqual({ FIRMWARE: 'second' })
    expect(await artifactsIn(designId)).toEqual({ FIRMWARE: null })
  })

  /**
   * A file of SPEC. Whatever is not ASCII in the name it was uploaded with is
   * an underscore in the one it is stored by.
   */
  const store = (
    originalFileName: string,
    fileHash: string,
    values: Partial<typeof vaultFiles.$inferInsert> = {},
  ) =>
    upload(originalFileName.replace(/[^\w.]/g, '_'), fileHash, {
      itemId: s.item('SPEC').id,
      originalFileName,
      ...values,
    })
  const old = new Date('2026-01-01')
  const replaced = { isLatestVersion: false }
  const second = { fileVersion: 2 }
  const forLarge = {
    any: [{ all: [{ family: 'size', values: ['l'] }] }],
  }

  async function deleteFile(itemId: string, fileHash: string): Promise<void> {
    const deleted = await testDb.db
      .update(vaultFiles)
      .set({ deletedAt: new Date() })
      .where(
        and(eq(vaultFiles.itemId, itemId), eq(vaultFiles.fileHash, fileHash)),
      )
      .returning({ id: vaultFiles.id })
    expect(deleted).toHaveLength(1)
  }

  /** The next revision of SPEC, which starts with the files of the one before. */
  async function reviseSpec(
    change?: (itemId: string) => Promise<unknown>,
  ): Promise<void> {
    await s.releaseAll()
    const order = await s.order('Next')
    await s.open(order, 'SPEC')
    await s.edit(order, 'SPEC', { description: 'next' })
    await change?.(await s.on(order, 'SPEC'))
    await s.release(order)
  }

  it('names the same file as the source when another one is stored under its name', async () => {
    const release = await store('发布.bin', 'release', { uploadedAt: old })
    await store('调试.bin', 'debug')
    const good = await store('fw.bin', 'good', { uploadedAt: old })
    await store('fw.bin', 'bad')
    const before = await store('左.png', 'left 1', {
      ...replaced,
      uploadedAt: old,
    })
    await store('左.png', 'left 2', { ...second, uploadedAt: old })
    await store('右.png', 'right 2', second)
    // Checked in from another program, which had changed its name
    const spaced = await store('a b.pdf', 'spaced', replaced)
    await store('a_b.pdf', 'underscored', second)
    await store('again.pdf', 'deleted', { deletedAt: old, uploadedAt: old })
    const again = await store('again.pdf', 'again 1', replaced)
    await store('again.pdf', 'again 2', second)
    await buildsInto('CARRIED OVER', release.id)
    await buildsInto('OF THE SAME NAME', good.id)
    await buildsInto('CHECKED IN', before.id)
    await buildsInto('CHECKED IN AS', spaced.id)
    await buildsInto('UPLOADED AGAIN', again.id)
    // As a release leaves a file that was uploaded again on its change order
    const first = await store('out.bin', 'out 1', {
      ...replaced,
      uploadedAt: old,
    })
    await store('out.bin', 'out 2')
    await buildsInto('REPLACED BY AN UPLOAD', first.id)
    const plan = await store('plan.pdf', 'for all')
    await buildsInto('NOW FOR ONE EXECUTION', plan.id)
    const late = await store('two orders.bin', 'uploaded last')
    await buildsInto('REPLACED BY AN EARLIER UPLOAD', late.id)
    const named = {
      'CARRIED OVER': 'release',
      'OF THE SAME NAME': 'good',
      'CHECKED IN': 'left 2',
      'CHECKED IN AS': 'underscored',
      'UPLOADED AGAIN': 'again 2',
      'REPLACED BY AN UPLOAD': 'out 2',
      'NOW FOR ONE EXECUTION': 'for all',
      'REPLACED BY AN EARLIER UPLOAD': 'uploaded last',
    }

    expect(await artifactsIn((await clone()).designId)).toEqual(named)
    await reviseSpec(async (itemId) => {
      await store('fw.bin', 'added', { itemId })
      await testDb.db
        .update(vaultFiles)
        .set({ ...replaced, applicability: forLarge })
        .where(
          and(
            eq(vaultFiles.itemId, itemId),
            eq(vaultFiles.fileHash, 'for all'),
          ),
        )
      await store('plan.pdf', 'for one', {
        ...second,
        itemId,
        applicability: forLarge,
      })
      // As it is when the order released last had uploaded its file first
      await testDb.db
        .update(vaultFiles)
        .set(replaced)
        .where(
          and(
            eq(vaultFiles.itemId, itemId),
            eq(vaultFiles.fileHash, 'uploaded last'),
          ),
        )
      await store('two orders.bin', 'released last', {
        itemId,
        uploadedAt: old,
      })
    })
    expect(await artifactsIn((await clone()).designId)).toEqual({
      ...named,
      'NOW FOR ONE EXECUTION': 'for one',
      'REPLACED BY AN EARLIER UPLOAD': 'released last',
    })
  })

  it('names no file in place of a deleted one, unless it was uploaded again', async () => {
    const release = await store('发布.bin', 'release', { uploadedAt: old })
    await store('调试.bin', 'debug 2', second)
    const good = await store('fw.bin', 'good', { uploadedAt: old })
    await store('fw.bin', 'bad')
    const before = await store('左.png', 'left 1', {
      ...replaced,
      uploadedAt: old,
    })
    await store('左.png', 'left 2', { ...second, deletedAt: new Date() })
    await store('右.png', 'right 1', { ...replaced, uploadedAt: old })
    await store('右.png', 'right 2', second)
    const lost = await store('lost.pdf', 'lost 2', {
      ...second,
      uploadedAt: old,
    })
    const drawing = await store('图纸.pdf', 'drawing')
    const forAll = await store('plan.pdf', 'for all', { uploadedAt: old })
    await buildsInto('DELETED', release.id)
    await buildsInto('OF THE SAME NAME', good.id)
    await buildsInto('CHECKED IN, THEN DELETED', before.id)
    await buildsInto('UPLOADED AGAIN', lost.id)
    await buildsInto('DELETED, AND ANOTHER UPLOADED', drawing.id)
    await buildsInto('DELETED, AND UPLOADED FOR ONE EXECUTION', forAll.id)
    await reviseSpec(async (itemId) => {
      for (const hash of ['release', 'good', 'lost 2', 'drawing', 'for all']) {
        await deleteFile(itemId, hash)
      }
      await store('plan.pdf', 'for one', {
        itemId,
        applicability: forLarge,
      })
      await store('lost.pdf', 'found', { itemId })
      await store('说明.pdf', 'manual', { itemId })
    })

    expect(await artifactsIn((await clone()).designId)).toEqual({
      DELETED: null,
      'OF THE SAME NAME': null,
      'CHECKED IN, THEN DELETED': null,
      'UPLOADED AGAIN': 'found',
      'DELETED, AND ANOTHER UPLOADED': null,
      'DELETED, AND UPLOADED FOR ONE EXECUTION': null,
    })
  })

  async function upload(
    name: string,
    fileHash: string,
    values: Partial<typeof vaultFiles.$inferInsert> = {},
  ) {
    return takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId: s.item('ASM').id,
          fileName: name,
          originalFileName: name,
          fileSize: 1,
          mimeType: 'application/octet-stream',
          fileHash,
          storagePath: `clone/${randomUUID()}`,
          uploadedBy: s.user.id,
          ...values,
        })
        .returning(),
    )
  }

  /** The files of a design, by the hash they were uploaded with. */
  async function filesIn(designId: string) {
    const rows = await testDb.db
      .select({ file: vaultFiles })
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .where(eq(items.designId, designId))
    const byHash = new Map(rows.map(({ file }) => [file.fileHash, file]))
    expect(byHash.size).toBe(rows.length)
    return byHash
  }

  it('has each file once, as main has it, with what belongs to it', async () => {
    const order = await s.order('Open')
    const elsewhere = await BranchService.getMainBranch(
      (await anotherDesign('Engineering')).id,
    )
    const older = await upload('frame.step', 'older', replaced)
    const preview = await upload('frame.png', 'preview')
    const model = await upload('frame.step', 'model', {
      ...second,
      thumbnailFileId: preview.id,
      applicability: forLarge,
      fileCategory: 'cad_model',
      categorySource: 'manual',
      isPrimaryModel: true,
      metadata: { from: 'a supplier' },
      isCheckedOut: true,
      checkedOutBy: s.user.id,
      checkedOutAt: new Date(),
    })
    await upload('frame.glb', 'mesh', {
      derivativeSourceFileId: model.id,
      derivativeSourceFileVersion: 2,
      derivativeConverter: 'occt',
      derivativeConverterVersion: '8',
    })
    await upload('old.glb', 'mesh of the older', {
      derivativeSourceFileId: older.id,
      derivativeSourceFileVersion: 1,
    })
    await upload('main.dwg', 'on main', { branchId: s.mainBranchId })
    // As a file is tagged that came along when its item was moved
    await upload('moved.dwg', 'on another main', { branchId: elsewhere!.id })
    await upload('draft.dwg', 'on an order', { branchId: order.branchId })
    await upload('gone.dwg', 'deleted', { deletedAt: new Date() })

    const files = await filesIn((await clone()).designId)

    expect([...files.keys()].sort()).toEqual([
      'mesh',
      'mesh of the older',
      'model',
      'on another main',
      'on main',
      'preview',
    ])
    const cloned = files.get('model')!
    expect(cloned).toEqual({
      ...model,
      id: cloned.id,
      itemId: cloned.itemId,
      fileVersion: 1,
      isCheckedOut: false,
      checkedOutBy: null,
      checkedOutAt: null,
      thumbnailFileId: files.get('preview')!.id,
    })
    expect(cloned.id).not.toBe(model.id)
    // Both name the clone's model; that it was made from the one before is all
    // that is known of the second
    expect(files.get('mesh')).toMatchObject({
      derivativeSourceFileId: cloned.id,
      derivativeSourceFileVersion: 1,
      derivativeConverter: 'occt',
    })
    expect(files.get('mesh of the older')).toMatchObject({
      derivativeSourceFileId: cloned.id,
      derivativeSourceFileVersion: null,
    })
    expect(files.get('on main')!.branchId).toBeNull()
    expect(files.get('on another main')!.branchId).toBeNull()
  })

  it('has CAD references that name the clone’s files, whichever version they were read at', async () => {
    const reference = (fileName: string, file: { id: string }) => ({
      path: fileName,
      fileName,
      occurrencePaths: [],
      fileId: file.id,
    })
    const bolt = await upload('bolt.dwg', 'bolt of A', {
      itemId: s.item('BOLT').id,
    })
    const frame = await upload('frame.dwg', 'frame 1', {
      isLatestVersion: false,
    })
    await upload('frame.dwg', 'frame 2', { fileVersion: 2 })
    // Checked in under another name, after which a different file took this one
    const renamed = await upload('site.dwg', 'site 1', {
      isLatestVersion: false,
      fileVersion: 3,
    })
    await upload('area.dwg', 'site 2', { fileVersion: 4 })
    await upload('site.dwg', 'another site')
    const drawing = await upload('asm.dwg', 'drawing')
    const structure: CadFileStructure = {
      schemaVersion: 2,
      cadSystem: 'BricsCAD V27.1',
      generator: 'cascadia-bricscad-connector/1.5.15',
      rows: [],
      references: [
        reference('bolt.dwg', bolt),
        reference('frame.dwg', frame),
        reference('site.dwg', renamed),
      ],
    }
    await testDb.db.insert(cadFileStructures).values({
      vaultFileId: drawing.id,
      snapshot: structure,
      createdBy: s.user.id,
      updatedBy: s.user.id,
    })
    await s.releaseAll()
    const order = await s.order('New bolt')
    await s.open(order, 'BOLT')
    await s.edit(order, 'BOLT', { description: 'longer' })
    await s.release(order)

    const files = await filesIn((await clone()).designId)

    const [cloned] = await testDb.db
      .select({ snapshot: cadFileStructures.snapshot })
      .from(cadFileStructures)
      .where(eq(cadFileStructures.vaultFileId, files.get('drawing')!.id))
    expect(cloned?.snapshot.references.map(({ fileId }) => fileId)).toEqual([
      files.get('bolt of A')!.id,
      files.get('frame 2')!.id,
      // Nothing says which file it is now. Not the one that has its old name.
      renamed.id,
    ])
  })
})
