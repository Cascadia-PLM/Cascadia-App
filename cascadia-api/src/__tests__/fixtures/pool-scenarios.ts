// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the pool-exhaustion suites arrange, with the services a user would go
 * through. Everything lands in a design the harness tracks, so its cleanup
 * covers it.
 */

import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import type { Part } from '@cascadia/commons/items/types/part'
import type {
  ConcurrentTestDatabase,
  SeededScope,
} from '../helpers/concurrent-db'
import { changeOrderDesigns } from '@/db/schema'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'

// The services load each other lazily, to break import cycles. Load them here:
// several callers arriving at the same first `await import()` is something
// Node takes in its stride and Vitest's module runner does not — it hands one
// of them a module that has not finished evaluating.
import '@/auth/AccessControlService'
import '@/auth/access'
import '@/jobs/JobService'
import '@/lifecycles/ApprovalService'
import '@/lifecycles/LifecycleDefinitionService'
import '@/lifecycles/LifecycleInstanceService'
import '@/services/ConflictDetectionService'
import '@/services/LifecycleService'
import '@/services/ThreadService'
import '@/services/VariantService'
import '@/services/VersionResolver'
import '@/vault/services/FileService'

export interface StoredPart {
  id: string
  masterId: string
  itemNumber: string
}

export const unique = () => randomUUID().slice(0, 8).toUpperCase()

/**
 * A design of the scope's program, whose change orders run the shipped
 * workflow — named, because other suites commit a default of their own while
 * they run, and releasing depends on the states being these.
 */
export async function createDesign(
  concurrent: ConcurrentTestDatabase,
  scope: SeededScope,
): Promise<string> {
  const design = await DesignService.create(
    {
      programId: scope.programId,
      name: `Design ${unique()}`,
      code: `PXD-${unique()}`,
      designType: 'Engineering',
      workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
    },
    scope.user.id,
  )
  concurrent.trackDesign(design.id)
  return design.id
}

export async function createPart(
  scope: SeededScope,
  overrides: Partial<Part> = {},
  options?: { importAsReleased?: boolean; bypassBranchProtection?: boolean },
): Promise<StoredPart> {
  const part = await ItemService.create<Part>(
    'Part',
    {
      itemType: 'Part',
      designId: scope.designId,
      name: `Part ${unique()}`,
      partType: 'Manufacture',
      ...overrides,
    },
    scope.user.id,
    options,
  )
  return {
    id: part.id!,
    masterId: part.masterId!,
    itemNumber: part.itemNumber!,
  }
}

/** A part main holds as released, at revision A. */
export function createReleasedPart(
  scope: SeededScope,
  overrides: Partial<Part> = {},
): Promise<StoredPart> {
  return createPart(
    scope,
    { revision: 'A', state: 'Released', ...overrides },
    { importAsReleased: true, bypassBranchProtection: true },
  )
}

/** Two parts, one the other's BOM child. */
export async function createAssembly(scope: SeededScope) {
  const parent = await createPart(scope)
  const child = await createPart(scope)
  await ItemRelationshipService.addRelationship(
    parent.id,
    child.id,
    'BOM',
    scope.user.id,
    { quantity: '1' },
  )
  return { parent, child }
}

export async function createChangeOrder(
  scope: SeededScope,
  designIds: Array<string> = [scope.designId],
): Promise<string> {
  const changeOrder = await ChangeOrderService.create(
    { changeType: 'ECO', name: `Change ${unique()}` },
    designIds,
    scope.user.id,
  )
  return changeOrder.id!
}

/** The branch a change order keeps in a design. */
export async function changeOrderBranch(
  concurrent: ConcurrentTestDatabase,
  changeOrderId: string,
  designId: string,
): Promise<string> {
  const [link] = await concurrent.db
    .select({ branchId: changeOrderDesigns.branchId })
    .from(changeOrderDesigns)
    .where(
      and(
        eq(changeOrderDesigns.changeOrderId, changeOrderId),
        eq(changeOrderDesigns.designId, designId),
      ),
    )
  if (!link?.branchId) throw new Error('change-order branch missing')
  return link.branchId
}

/**
 * A change-order branch to work on, one per caller: writers of one branch
 * queue for its row, which is a different question from the one asked here.
 */
export async function openBranch(
  concurrent: ConcurrentTestDatabase,
  scope: SeededScope,
): Promise<string> {
  return changeOrderBranch(
    concurrent,
    await createChangeOrder(scope),
    scope.designId,
  )
}

/** A part, checked out to a change-order branch of its own. */
export async function checkedOutPart(
  concurrent: ConcurrentTestDatabase,
  scope: SeededScope,
) {
  const part = await createPart(scope)
  const branchId = await openBranch(concurrent, scope)
  await CheckoutService.checkout(
    { branchId, itemMasterId: part.masterId },
    scope.user.id,
  )
  return { part, branchId }
}

/** A part that exists on a branch only. */
export function createPartOnBranch(
  scope: SeededScope,
  designId: string,
  branchId: string,
) {
  const itemNumber = `PXB-${unique()}`
  return CheckoutService.createOnBranch(
    { designId, itemNumber, itemType: 'Part', name: itemNumber },
    branchId,
    `Add ${itemNumber}`,
    scope.user.id,
  )
}

/** Move a change order, and fail with the reason if it did not move. */
export async function moveChangeOrder(
  scope: SeededScope,
  changeOrderId: string,
  toState: string,
): Promise<void> {
  const { result } = await ChangeOrderService.executeWorkflowTransition(
    changeOrderId,
    toState,
    scope.user.id,
  )
  if (!result.success) throw new Error(result.error ?? 'not transitioned')
}
