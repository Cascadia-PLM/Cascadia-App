// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this module adds to the digital thread and to impact analysis: the
 * walks that fill the `requirements` and `validation` lanes, the two coverage
 * figures computed over them, the evidence a physical unit carries, and the
 * edge types impact analysis follows. Core declares the registries
 * (`services/thread-lanes.ts`) and names none of this.
 */

import { and, eq, inArray } from 'drizzle-orm'
import type {
  ThreadEdgeRow,
  ThreadLaneWalk,
  ThreadPhysicalReach,
} from '@/services/thread-lanes'
import type { ThreadEdge } from '@cascadia/commons/thread/types'
import { db } from '@/db'
import { notDeleted } from '@/db/filters'
import { itemRelationships, items } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { followSupersededRows } from '@/items/version-lineage'
import {
  REQUIREMENTS_THREAD_DOMAIN,
  VALIDATION_THREAD_DOMAIN,
} from '@/requirements/definitions'
import {
  DERIVES_FROM_RELATIONSHIP,
  EVIDENCES_RELATIONSHIP,
  SATISFIES_RELATIONSHIP,
  VALIDATES_RELATIONSHIP,
  VERIFIED_BY_RELATIONSHIP,
} from '@/requirements/relationships'
import {
  registerImpactRule,
  registerPhysicalReach,
  registerThreadCoverage,
  registerThreadItemType,
  registerThreadLane,
} from '@/services/thread-lanes'

/** A stored edge as the thread draws it, between the two given ends. */
function crossEdge(
  rel: ThreadEdgeRow,
  sourceId: string,
  targetId: string,
): ThreadEdge {
  return {
    id: rel.id,
    sourceId,
    targetId,
    relationshipType: rel.relationshipType,
    domain: 'cross',
    quantity: rel.quantity,
    option: rel.option ?? null,
    derivationMethod: null,
  }
}

function outgoingEdges(
  itemId: string,
  relationshipType: string,
): Promise<Array<ThreadEdgeRow>> {
  return db
    .select()
    .from(itemRelationships)
    .where(
      and(
        eq(itemRelationships.sourceId, itemId),
        eq(itemRelationships.relationshipType, relationshipType),
      ),
    )
}

/**
 * Traverse requirements (SATISFIES relationships).
 * Finds requirements that the item satisfies (item is source, requirement is
 * target), and records who satisfies the item when it is itself a requirement.
 */
async function walkRequirements(walk: ThreadLaneWalk): Promise<void> {
  const { itemId, lanes, relationships, visitedIds } = walk
  const requirementsNodes = lanes.requirements

  for (const rel of await outgoingEdges(itemId, SATISFIES_RELATIONSHIP)) {
    if (walk.preservesIdentity && visitedIds.has(rel.targetId)) continue

    // Get the requirement at the walk's context
    const resolvedItem = await walk.fetchResolved(rel.targetId, 'Requirement')
    if (!resolvedItem || visitedIds.has(resolvedItem.id)) continue

    visitedIds.add(resolvedItem.id)
    requirementsNodes.push(
      await walk.toNode(resolvedItem, REQUIREMENTS_THREAD_DOMAIN),
    )
    relationships.push(crossEdge(rel, itemId, resolvedItem.id))

    await walkParentRequirements(walk, resolvedItem.id, walk.depth - 1)
  }

  // SATISFIES relationships where this item is the target (is a requirement
  // being satisfied), read version-aware — the edge belongs to the satisfying
  // item, so neither end's revision history is visible from the raw target id
  // alone.
  for (const rel of await walk.incomingLinks(itemId, SATISFIES_RELATIONSHIP)) {
    if (visitedIds.has(rel.sourceId)) continue

    // The satisfying item must still exist (not deleted) for the edge to be
    // meaningful. It is not added to the requirements lane — it belongs in
    // the engineering/manufacturing lanes — but the relationship is recorded
    // to show the connection.
    const [sourceItem] = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.id, rel.sourceId), notDeleted()))
      .limit(1)
    if (!sourceItem) continue

    relationships.push(crossEdge(rel, rel.sourceId, itemId))
  }
}

/**
 * Traverse parent requirements (the hierarchy held in `parentRequirementId`).
 *
 * The column names the parent's version row at derive time and is never
 * re-pointed, so a stale id has to be followed forward before the row is
 * fetched. Without that the live thread drew a Released child hanging off
 * the superseded Draft row an ECO had already replaced; the at-context walk
 * self-corrected only because it re-resolves by master.
 */
async function walkParentRequirements(
  walk: ThreadLaneWalk,
  requirementId: string,
  depth: number,
): Promise<void> {
  if (depth <= 0) return

  const [reqData] = await db
    .select({ parentRequirementId: requirements.parentRequirementId })
    .from(requirements)
    .where(eq(requirements.itemId, requirementId))
    .limit(1)
  if (!reqData?.parentRequirementId) return

  const storedParentId = reqData.parentRequirementId
  const parentId =
    (await followSupersededRows([storedParentId])).get(storedParentId) ??
    storedParentId

  if (walk.preservesIdentity && walk.visitedIds.has(parentId)) return

  const resolvedItem = await walk.fetchResolved(parentId)
  if (!resolvedItem || walk.visitedIds.has(resolvedItem.id)) return

  walk.visitedIds.add(resolvedItem.id)
  walk.lanes.requirements.push(
    await walk.toNode(resolvedItem, REQUIREMENTS_THREAD_DOMAIN),
  )

  // Synthetic edge for the hierarchy (child → parent)
  walk.relationships.push({
    id: `derives-${requirementId}-${resolvedItem.id}`,
    sourceId: requirementId,
    targetId: resolvedItem.id,
    relationshipType: DERIVES_FROM_RELATIONSHIP,
    domain: 'same',
    quantity: null,
    derivationMethod: null,
  })

  await walkParentRequirements(walk, resolvedItem.id, depth - 1)
}

/**
 * Traverse the validation lane (VERIFIED_BY and VALIDATES relationships).
 * Finds test cases that verify requirements or validate parts, and — when the
 * focal item is itself a test case — the requirements it verifies and the
 * parts it validates.
 */
async function walkValidation(walk: ThreadLaneWalk): Promise<void> {
  const { itemId, lanes, visitedIds } = walk

  // VERIFIED_BY where this item is the target (requirement being verified)
  for (const rel of await walk.incomingLinks(
    itemId,
    VERIFIED_BY_RELATIONSHIP,
  )) {
    await addVerifyingTestCase(walk, rel)
  }

  // VERIFIED_BY where this test case is the source
  for (const rel of await outgoingEdges(itemId, VERIFIED_BY_RELATIONSHIP)) {
    // If the verified requirement is not yet in the graph, add it
    let edgeTargetId = rel.targetId
    if (!visitedIds.has(rel.targetId)) {
      const resolvedReq = await walk.fetchResolved(rel.targetId, 'Requirement')
      if (resolvedReq) {
        edgeTargetId = resolvedReq.id
        if (!visitedIds.has(resolvedReq.id)) {
          visitedIds.add(resolvedReq.id)
          lanes.requirements.push(
            await walk.toNode(resolvedReq, REQUIREMENTS_THREAD_DOMAIN),
          )
        }
      }
    }
    walk.pushEdgeUnique(crossEdge(rel, itemId, edgeTargetId))
  }

  // VALIDATES (test case → part): the edge, without adding the part to the
  // validation lane.
  for (const rel of await outgoingEdges(itemId, VALIDATES_RELATIONSHIP)) {
    walk.pushEdgeUnique(crossEdge(rel, itemId, rel.targetId))
  }

  // VALIDATES where this part is the target — the edge belongs to the test
  // case, so revising the part does not carry it.
  for (const rel of await walk.incomingLinks(itemId, VALIDATES_RELATIONSHIP)) {
    await addVerifyingTestCase(walk, rel)
  }
}

/**
 * Add the test case on the source side of a VERIFIED_BY/VALIDATES edge to the
 * validation lane, recording the edge either way (deduplicated when the node
 * was already reached from another direction).
 */
async function addVerifyingTestCase(
  walk: ThreadLaneWalk,
  rel: ThreadEdgeRow,
): Promise<void> {
  const targetItemId = walk.itemId
  if (walk.visitedIds.has(rel.sourceId)) {
    // Still add the relationship even if the node was visited
    walk.pushEdgeUnique(crossEdge(rel, rel.sourceId, targetItemId))
    return
  }

  // Get the test case at the walk's context
  const resolvedItem = await walk.fetchResolved(rel.sourceId)
  if (!resolvedItem) return

  if (walk.visitedIds.has(resolvedItem.id)) {
    // Two raw rows resolved to the same version — record the edge only
    walk.pushEdgeUnique(crossEdge(rel, resolvedItem.id, targetItemId))
    return
  }

  walk.visitedIds.add(resolvedItem.id)
  walk.lanes.validation.push(
    await walk.toNode(resolvedItem, VALIDATION_THREAD_DOMAIN),
  )
  walk.relationships.push({
    id: rel.id,
    sourceId: resolvedItem.id,
    targetId: targetItemId,
    relationshipType: rel.relationshipType,
    domain: 'cross',
    quantity: rel.quantity,
    derivationMethod: null,
  })
}

/** Requirements evidenced by the instances the physical walk reached. */
async function collectEvidence(reach: ThreadPhysicalReach): Promise<void> {
  if (!reach.requestedDomains.includes(REQUIREMENTS_THREAD_DOMAIN)) return

  const evidenceEdges = await db
    .select()
    .from(itemRelationships)
    .where(
      and(
        inArray(itemRelationships.sourceId, [...reach.physicalPartIds]),
        eq(itemRelationships.relationshipType, EVIDENCES_RELATIONSHIP),
      ),
    )

  for (const rel of evidenceEdges) {
    if (!reach.visitedIds.has(rel.targetId)) {
      const [reqItem] = await db
        .select()
        .from(items)
        .where(
          and(
            eq(items.id, rel.targetId),
            eq(items.itemType, 'Requirement'),
            notDeleted(),
          ),
        )
        .limit(1)
      if (!reqItem) continue
      reach.visitedIds.add(reqItem.id)
      reach.lanes.requirements.push(
        await reach.toNode(reqItem, REQUIREMENTS_THREAD_DOMAIN),
      )
    }
    reach.pushEdgeUnique(crossEdge(rel, rel.sourceId, rel.targetId))
  }
}

/** A percentage to one decimal place. */
function percent(part: number, whole: number): number {
  return Math.round((part / whole) * 100 * 10) / 10
}

let done = false

/** Register the module's thread and impact contributions. Idempotent. */
export function registerRequirementsThread(): void {
  if (done) return
  done = true

  // A requirement is in its own lane only as the item a thread is drawn
  // around; test plans and cases are in the validation lane wherever reached.
  registerThreadItemType('Requirement', {
    domain: REQUIREMENTS_THREAD_DOMAIN,
    focalOnly: true,
    walksStructure: false,
  })
  registerThreadItemType('TestCase', { domain: VALIDATION_THREAD_DOMAIN })
  registerThreadItemType('TestPlan', { domain: VALIDATION_THREAD_DOMAIN })

  registerThreadLane({
    domain: REQUIREMENTS_THREAD_DOMAIN,
    walk: walkRequirements,
    // Where the item satisfies a requirement
    countLinks: async (itemId) =>
      (await outgoingEdges(itemId, SATISFIES_RELATIONSHIP)).length,
  })
  registerThreadLane({
    domain: VALIDATION_THREAD_DOMAIN,
    walk: walkValidation,
    // Both incoming, and both read the way the walk does — the summary badge
    // has to agree with the thread the user opens from it.
    countLinks: async (itemId, incomingLinks) =>
      (await incomingLinks(itemId, VERIFIED_BY_RELATIONSHIP)).length +
      (await incomingLinks(itemId, VALIDATES_RELATIONSHIP)).length,
  })

  // % of engineering/manufacturing items that satisfy at least one requirement
  registerThreadCoverage('requirementsCoverage', (lanes, relationships) => {
    const total = lanes.engineering.length + lanes.manufacturing.length
    if (total === 0) return 0
    const satisfying = new Set<string>()
    for (const rel of relationships) {
      if (rel.relationshipType === SATISFIES_RELATIONSHIP) {
        satisfying.add(rel.sourceId)
      }
    }
    return percent(satisfying.size, total)
  })
  // % of requirements that have at least one test case
  registerThreadCoverage('testCoverage', (lanes, relationships) => {
    if (lanes.requirements.length === 0) return 0
    const verified = new Set<string>()
    for (const rel of relationships) {
      if (rel.relationshipType === VERIFIED_BY_RELATIONSHIP) {
        verified.add(rel.targetId)
      }
    }
    return percent(verified.size, lanes.requirements.length)
  })

  registerPhysicalReach(collectEvidence)

  registerImpactRule(SATISFIES_RELATIONSHIP, {
    reason: 'Satisfies this requirement',
    requiredAction: {
      specification_change: 'Verify requirement satisfaction still valid',
      obsolescence: 'Identify alternative item to satisfy requirement',
    },
  })
  registerImpactRule(VERIFIED_BY_RELATIONSHIP, {
    reason: 'Test case verifies this requirement',
    requiredAction: {
      specification_change: 'Update test case to verify new specification',
    },
  })
  registerImpactRule(VALIDATES_RELATIONSHIP, {
    reason: 'Test case validates this part',
    requiredAction: {
      revision: 'Re-run validation test on new revision',
      obsolescence: 'Archive test case or redirect to replacement',
    },
  })
}

/** Reset the once-guard. Tests only. */
export function resetRequirementsThread(): void {
  done = false
}
