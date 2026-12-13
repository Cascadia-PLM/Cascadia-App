// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Design workflow policies: which parts may join a running change order.
 *
 * Security gate. A change order runs one workflow, chosen at creation from its
 * designs. A part added later is reviewed under that workflow, so a part whose
 * design belongs on another one would skip its own review. Creation refuses
 * such a pair; these are the other ways in, each through the real service and,
 * where it matters, through to the release.
 *
 * The shape throughout is the one the policies exist for: a library design on
 * the flexible workflow next to engineering designs on the standard one.
 *
 * On `ConcurrentTestDatabase` because a refusal has to leave nothing behind,
 * which a suite-wide transaction cannot show, and the release needs its own.
 *
 * Run: npx vitest run cascadia-api/src/items/services/ChangeOrderService.workflow-scope.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import { ChangeOrderService } from './ChangeOrderService'
import { ItemService } from './ItemService'
import type { Part } from '@cascadia/commons/items/types/part'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { takeFirst } from '@/db/take-first'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  items,
  lifecycleDefinitions,
  lifecycleInstances,
} from '@/db/schema'
import { ValidationError } from '@/errors'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { LifecycleService } from '@/services/LifecycleService'

// Import to register item types
import '@/items/registerItemTypes.server'

const STANDARD = LIFECYCLE_IDS.changeOrder
const FLEXIBLE = LIFECYCLE_IDS.flexibleChangeOrder

describe('design workflow policies and the scope of a running change order', () => {
  const concurrent = new ConcurrentTestDatabase()
  const ownDefinitions: Array<string> = []
  let userId: string
  let programId: string
  let names: { standard: string; flexible: string }

  beforeAll(async () => {
    concurrent.setup()
    const name = async (id: string) =>
      takeFirst(
        await concurrent.db
          .select({ name: lifecycleDefinitions.name })
          .from(lifecycleDefinitions)
          .where(eq(lifecycleDefinitions.id, id)),
      ).name
    names = { standard: await name(STANDARD), flexible: await name(FLEXIBLE) }
  })

  afterEach(async () => {
    await concurrent.cleanup()
    for (const id of ownDefinitions.splice(0)) {
      await concurrent.db
        .delete(lifecycleDefinitions)
        .where(eq(lifecycleDefinitions.id, id))
    }
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  async function setUp() {
    const scope = await concurrent.seedScope('workflow-scope')
    userId = scope.user.id
    programId = scope.programId
  }

  async function design(
    ecoWorkflowId: string | null,
    designType: 'Engineering' | 'Library' = 'Engineering',
  ): Promise<string> {
    const created = await DesignService.create(
      {
        programId,
        name: 'Workflow scope',
        code: `WFS-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType,
        ...(ecoWorkflowId && { workflowPolicies: { ECO: ecoWorkflowId } }),
      },
      userId,
    )
    concurrent.trackDesign(created.id)
    return created.id
  }

  /** A released part, tracked on its design's main branch. */
  async function part(designId: string, usageOf?: string) {
    const created = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name: 'Bracket',
        partType: 'Manufacture',
      },
      userId,
      { bypassBranchProtection: true },
    )
    const row = takeFirst(
      await concurrent.db
        .update(items)
        .set({ state: 'Released', ...(usageOf && { usageOf }) })
        .where(eq(items.id, created.id!))
        .returning(),
    )
    const main = await BranchService.getMainBranch(designId)
    await concurrent.db.insert(branchItems).values({
      branchId: main!.id,
      itemMasterId: row.masterId,
      currentItemId: row.id,
      baseItemId: row.id,
      changeType: null,
    })
    return row
  }

  async function changeOrder(designId: string): Promise<string> {
    const created = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Workflow scope' },
      [designId],
      userId,
    )
    return created.id!
  }

  const revise = (changeOrderId: string, itemId: string) =>
    ChangeOrderService.addAffectedItem(
      changeOrderId,
      { affectedItemId: itemId, changeAction: 'revise' },
      userId,
    )

  const scopeOf = async (changeOrderId: string) =>
    (
      await concurrent.db
        .select({ masterId: changeOrderAffectedItems.affectedItemMasterId })
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))
    ).map((row) => row.masterId)

  async function linkedBranch(changeOrderId: string, designId: string) {
    const link = await concurrent.db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(
        and(
          eq(changeOrderDesigns.changeOrderId, changeOrderId),
          eq(changeOrderDesigns.designId, designId),
        ),
      )
    return link.at(0)?.branchId ?? null
  }

  const trackedOn = async (branchId: string) =>
    (
      await concurrent.db
        .select({ masterId: branchItems.itemMasterId })
        .from(branchItems)
        .where(eq(branchItems.branchId, branchId))
    ).map((row) => row.masterId)

  async function expectRefused(attempt: Promise<unknown>) {
    const error = await attempt.then(
      () => null,
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as Error).message).toContain(names.flexible)
    expect((error as Error).message).toContain(names.standard)
  }

  describe('a design with no policy of its own', () => {
    it('keeps its parts out of a change order another design moved off the default', async () => {
      await setUp()
      const library = await design(FLEXIBLE, 'Library')
      const engineering = await design(null)
      const engineeringPart = await part(engineering)
      const eco = await changeOrder(library)

      await expectRefused(revise(eco, engineeringPart.id))
      await expectRefused(
        ChangeOrderService.addDesign(eco, engineering, userId),
      )
      await expectRefused(
        ChangeOrderService.checkoutItem(eco, engineeringPart.id, userId),
      )

      expect(await scopeOf(eco)).toEqual([])
      expect(await linkedBranch(eco, engineering)).toBeNull()
      const left = await concurrent.db
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(
            eq(branches.designId, engineering),
            eq(branches.changeOrderItemId, eco),
          ),
        )
      expect(left).toEqual([])
    })

    it('still refuses after the policy that chose the workflow is cleared', async () => {
      await setUp()
      const library = await design(FLEXIBLE, 'Library')
      const engineeringPart = await part(await design(null))
      const eco = await changeOrder(library)
      await DesignService.update(
        library,
        { workflowPolicies: { ECO: null } },
        userId,
      )

      await expectRefused(revise(eco, engineeringPart.id))
    })

    it('can join a change order that started on a default changed since', async () => {
      await setUp()
      const eco = await changeOrder(await design(null))
      // The mapping is one row shared by every suite, so the instance moves
      // instead: it runs a workflow the mapping no longer names
      await concurrent.db
        .update(lifecycleInstances)
        .set({ workflowDefinitionId: FLEXIBLE })
        .where(eq(lifecycleInstances.itemId, eco))
      const other = await part(await design(null))

      await revise(eco, other.id)
      expect(await scopeOf(eco)).toEqual([other.masterId])
    })
  })

  describe('a design linked because it uses a revised part', () => {
    /** A library revision that reaches into a design on the given policy. */
    async function libraryRevision(engineeringPolicy: string | null) {
      await setUp()
      const library = await design(FLEXIBLE, 'Library')
      const engineering = await design(engineeringPolicy)
      const libraryPart = await part(library)
      await part(engineering, libraryPart.id)
      const ownPart = await part(engineering)
      const eco = await changeOrder(library)
      await revise(eco, libraryPart.id)
      const branchId = await linkedBranch(eco, engineering)
      // The link itself is wanted: reviewers see where the part is used
      expect(branchId).not.toBeNull()
      return { eco, engineering, libraryPart, ownPart, branchId: branchId! }
    }

    it.each([
      ['set to the standard workflow', STANDARD],
      ['without a policy', null],
    ])(
      "keeps the design's own parts off the branch (%s)",
      async (_name, policy) => {
        const { eco, engineering, libraryPart, ownPart, branchId } =
          await libraryRevision(policy)
        const target = { branchId, itemMasterId: ownPart.masterId }

        await expectRefused(CheckoutService.checkout(target, userId))
        // A refusal that left the row behind would let the second try through
        await expectRefused(CheckoutService.checkout(target, userId))
        await expectRefused(
          CheckoutService.ensureRevisionWorkingCopy(ownPart, branchId, userId),
        )
        await expectRefused(
          ItemService.createOnBranch(
            'Part',
            {
              itemType: 'Part',
              designId: engineering,
              name: 'New part',
              partType: 'Manufacture',
            } as Part,
            branchId,
            'Create',
            userId,
          ),
        )
        await expectRefused(
          CheckoutService.deleteOnBranch(
            ownPart.masterId,
            branchId,
            'Delete',
            userId,
          ),
        )

        expect(await trackedOn(branchId)).toEqual([])
        expect(await scopeOf(eco)).toEqual([libraryPart.masterId])
      },
    )

    it('does not stop the library part from being released', async () => {
      const { eco, libraryPart, ownPart } = await libraryRevision(STANDARD)
      await ChangeOrderMergeService.merge(eco, userId)

      const current = async (masterId: string) =>
        takeFirst(
          await concurrent.db
            .select({ revision: items.revision })
            .from(items)
            .where(
              and(eq(items.masterId, masterId), eq(items.isCurrent, true)),
            ),
        ).revision
      expect(await current(libraryPart.masterId)).toBe('B')
      expect(await current(ownPart.masterId)).toBe('A')
    })
  })

  it('refuses to adopt a workspace from a design on another workflow', async () => {
    await setUp()
    const engineering = await design(STANDARD)
    const workspace = await BranchService.createWorkspaceBranch(
      engineering,
      userId,
      `ws-${randomUUID().slice(0, 6)}`,
    )
    await ItemService.createOnBranch(
      'Part',
      {
        itemType: 'Part',
        designId: engineering,
        name: 'Draft',
        partType: 'Manufacture',
      } as Part,
      workspace.id,
      'Create',
      userId,
    )
    const eco = await changeOrder(await design(FLEXIBLE, 'Library'))

    await expectRefused(
      ChangeOrderService.adoptWorkspaceItems(eco, workspace.id, userId),
    )

    expect(await trackedOn(workspace.id)).toHaveLength(1)
    expect(await scopeOf(eco)).toEqual([])
    expect(await linkedBranch(eco, engineering)).toBeNull()
  })

  it('applies a changed policy to new change orders, not to one under way', async () => {
    await setUp()
    const changed = await design(null)
    const [first, second, third] = [
      await part(changed),
      await part(changed),
      await part(changed),
    ]
    const eco = await changeOrder(changed)
    await revise(eco, first.id)
    await DesignService.update(
      changed,
      { workflowPolicies: { ECO: FLEXIBLE } },
      userId,
    )

    // Its parts are already being reviewed here, so more of them may join
    await revise(eco, second.id)
    await ChangeOrderService.checkoutItem(eco, third.id, userId)
    expect((await scopeOf(eco)).sort()).toEqual(
      [first.masterId, second.masterId, third.masterId].sort(),
    )

    // A design with no parts here yet gets no such pass
    const other = await part(await design(FLEXIBLE))
    await expectRefused(revise(eco, other.id))
  })

  it('can name the states of a workflow only a design policy chose', async () => {
    await setUp()
    const shipped = takeFirst(
      await concurrent.db
        .select()
        .from(lifecycleDefinitions)
        .where(eq(lifecycleDefinitions.id, STANDARD)),
    )
    const id = randomUUID()
    const stateId = `LibraryCheck-${id.slice(0, 8)}`
    await concurrent.db.insert(lifecycleDefinitions).values({
      ...shipped,
      id,
      name: `Library check ${id.slice(0, 8)}`,
      definition: JSON.parse(
        JSON.stringify(shipped.definition).replaceAll(
          '"InReview"',
          `"${stateId}"`,
        ),
      ),
    })
    ownDefinitions.push(id)
    const knows = async () =>
      (await LifecycleService.getRenderableStates('ChangeOrder')).some(
        (state) => state.id === stateId,
      )
    expect(await knows()).toBe(false)

    const library = await design(id, 'Library')
    expect(await knows()).toBe(true)

    // The change order keeps its workflow when the design lets go of it
    await changeOrder(library)
    await DesignService.update(
      library,
      { workflowPolicies: { ECO: null } },
      userId,
    )
    expect(await knows()).toBe(true)
  })
})
