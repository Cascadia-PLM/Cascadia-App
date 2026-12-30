// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a change order's release would do, as one reader may see it.
 *
 * A change order spans designs, and opening it takes one of them. Its preview
 * and its conflicts are worked out for the whole of it — a release merges every
 * design or none — and that answer names items, designs and values from all of
 * them. So the finished answer is cut down here to what lies in designs the
 * reader may open, the rule `ChangeOrderService.getAffectedItemsForViewer`
 * follows for the list of affected items.
 *
 * - An entry stays when the reader may open every design it speaks of: the one
 *   whose branch it is on, and the item's own. For a change order built through
 *   the services the two are the same.
 * - Verdicts are left as they are: whether it can be released, whether there
 *   are conflicts, how many. A reader told "releasable" because what stops it
 *   is out of their sight would be told something false. Where the reason
 *   itself is withheld, one sentence says that there is one.
 * - `hasRestricted` says that something was left out, and never what: neither a
 *   name nor a design.
 */

import { inArray, or } from 'drizzle-orm'
import type {
  ConflictDetectionResult,
  ItemConflict,
} from '@cascadia/commons/services/types/conflicts'
import type {
  ConflictReview,
  EnrichedItemConflict,
} from '@cascadia/commons/services/types/conflict-review'
import type {
  ReleaseIssue,
  ReleasePreview,
} from '@/services/ChangeOrderMergeService'
import type {
  ChangeOrderBranchGraph,
  ChangeOrderBranchHistory,
} from '@/services/ChangeOrderBranchHistoryService'
import { db } from '@/db'
import { branches, items } from '@/db/schema'
import { PermissionDeniedError } from '@/errors'
import { requireChangeOrderAccess } from '@/auth/access'
import { AccessControlService } from '@/auth/AccessControlService'
import { ChangeOrderBranchHistoryService } from '@/services/ChangeOrderBranchHistoryService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { ConflictReviewService } from '@/services/ConflictReviewService'

/** What a reader is told when the reason itself is not theirs to read. */
const WITHHELD_BLOCKER =
  'Something in a part of this change order that you cannot open is stopping its release.'

/** Ids per query, each bound twice, well under Postgres's 65,535 parameters. */
const LOOKUP_CHUNK = 10_000

/** What one reader may open of a change order. */
interface Reach {
  /** Part of the change order lies in designs they may not. */
  hasRestricted: boolean
  /** `null` is an item of no design, which is outside every program. */
  design: (designId: string | null) => boolean
  /** Null for a reader nothing is withheld from. */
  designIds: ReadonlySet<string> | null
}

/** Refuses a reader who may not open the change order at all. */
async function reachOf(userId: string, changeOrderId: string): Promise<Reach> {
  const { hasRestricted } = await requireChangeOrderAccess(
    userId,
    changeOrderId,
  )
  const accessible = await AccessControlService.getAccessibleDesignIds(userId)
  if (accessible === null) {
    return { hasRestricted: false, design: () => true, designIds: null }
  }
  const designIds = new Set(accessible)
  return {
    hasRestricted,
    design: (designId) => designId === null || designIds.has(designId),
    designIds,
  }
}

/**
 * Whether the reader may open each of these, read together rather than one by
 * one. An item is named by the version or by its master; a master is readable
 * when a version of it is, the way the by-id gate would let them open that
 * version.
 *
 * What the database does not know is not readable, so an answer that names
 * something gone is withheld from a reader with limits rather than guessed at.
 */
async function readableAmong(
  reach: Reach,
  named: { items: Iterable<string>; branches?: Iterable<string> },
): Promise<{
  item: (id: string) => boolean
  branch: (id: string) => boolean
}> {
  if (reach.designIds === null) {
    return { item: () => true, branch: () => true }
  }
  const itemIds = [...new Set(named.items)]
  const branchIds = [...new Set(named.branches ?? [])]
  const readable = new Set<string>()

  for (let i = 0; i < itemIds.length; i += LOOKUP_CHUNK) {
    const chunk = itemIds.slice(i, i + LOOKUP_CHUNK)
    const rows = await db
      .select({
        id: items.id,
        masterId: items.masterId,
        designId: items.designId,
      })
      .from(items)
      .where(or(inArray(items.id, chunk), inArray(items.masterId, chunk)))
    for (const row of rows) {
      if (!reach.design(row.designId)) continue
      readable.add(row.id)
      readable.add(row.masterId)
    }
  }
  // Those of the change orders involved, so never many
  if (branchIds.length > 0) {
    const rows = await db
      .select({ id: branches.id, designId: branches.designId })
      .from(branches)
      .where(inArray(branches.id, branchIds))
    for (const row of rows) {
      if (reach.design(row.designId)) readable.add(row.id)
    }
  }
  const has = (id: string) => readable.has(id)
  return { item: has, branch: has }
}

/** The values that are there: an id a conflict does not have is ''. */
const present = (ids: Array<string | null | undefined>) =>
  ids.filter((id): id is string => Boolean(id))

// ============================================================================
// The release preview
// ============================================================================

export async function releasePreviewForViewer(
  changeOrderId: string,
  userId: string,
): Promise<ReleasePreview & { hasRestricted: boolean }> {
  const reach = await reachOf(userId, changeOrderId)
  const { issues, ...preview } =
    await ChangeOrderMergeService.previewMerge(changeOrderId)
  if (reach.designIds === null) return { ...preview, hasRestricted: false }

  const namedBy = (conflict: ReleasePreview['allConflicts'][number]) =>
    present([conflict.itemId, conflict.mainVersion, conflict.branchBase])
  const readable = await readableAmong(reach, {
    items: [
      ...preview.designs.flatMap((design) =>
        design.items.flatMap((item) => [
          item.itemId,
          ...present(
            (item.lineChanges ?? []).map((line) => line.lineItemMasterId),
          ),
        ]),
      ),
      ...preview.allConflicts.flatMap(namedBy),
      ...preview.traceImpact.links.flatMap((link) => [
        link.source.itemId,
        link.target.itemId,
      ]),
    ],
  })

  let withheld = false
  /** `filter`, remembering that something did not pass. */
  const keep = <T>(all: Array<T>, isReadable: (one: T) => boolean) => {
    const kept = all.filter(isReadable)
    if (kept.length < all.length) withheld = true
    return kept
  }
  const mayName = (conflict: ReleasePreview['allConflicts'][number]) =>
    namedBy(conflict).every(readable.item)

  const designs = keep(preview.designs, (design) =>
    // An entry for items of no design carries a word in place of the id
    design.designId === 'no-design' ? true : reach.design(design.designId),
  ).map((design) => ({
    ...design,
    conflicts: keep(design.conflicts, mayName),
    items: keep(design.items, (item) => readable.item(item.itemId)).map(
      (item) =>
        item.lineChanges
          ? {
              ...item,
              lineChanges: keep(
                item.lineChanges,
                ({ lineItemMasterId: named }) =>
                  named !== undefined && readable.item(named),
              ),
            }
          : item,
    ),
  }))
  const allConflicts = keep(
    preview.allConflicts,
    (conflict) =>
      conflict.designId !== undefined &&
      reach.design(conflict.designId) &&
      mayName(conflict),
  )
  const links = keep(
    preview.traceImpact.links,
    (link) =>
      readable.item(link.source.itemId) && readable.item(link.target.itemId),
  )
  const isReadableIssue = (issue: ReleaseIssue) =>
    issue.designIds.every(reach.design)
  const readableIssues = keep(issues, isReadableIssue)
  const blockerWithheld = issues.some(
    (issue) => issue.blocks && !isReadableIssue(issue),
  )

  return {
    ...preview,
    designs,
    totalItems: designs.reduce((sum, { items: own }) => sum + own.length, 0),
    validationIssues: [
      ...readableIssues.map((issue) => issue.message),
      ...(blockerWithheld ? [WITHHELD_BLOCKER] : []),
    ],
    allConflicts,
    // Not a verdict: what the listed claims come to
    traceImpact: {
      suspectAfterRelease: links.length,
      newlySuspect: links.filter((link) => !link.alreadySuspect).length,
      links,
    },
    hasRestricted: reach.hasRestricted || withheld,
  }
}

// ============================================================================
// Conflicts and their reviews
// ============================================================================

/** Which of these conflicts the reader may be shown. */
async function readableConflicts(
  reach: Reach,
  conflicts: Array<ItemConflict>,
): Promise<{
  conflict: (conflict: ItemConflict) => boolean
  line: (masterId: string) => boolean
}> {
  const versionsOf = (conflict: ItemConflict) =>
    present([conflict.ourItemId, conflict.theirItemId, conflict.baseItemId])
  const branchesOf = (conflict: ItemConflict) =>
    present([conflict.ourBranchId, conflict.theirBranchId])
  const readable = await readableAmong(reach, {
    items: conflicts.flatMap((conflict) => [
      ...present([conflict.itemMasterId]),
      ...versionsOf(conflict),
      ...present(
        conflict.fieldConflicts.map((field) => field.lineItemMasterId),
      ),
    ]),
    branches: conflicts.flatMap(branchesOf),
  })
  return {
    conflict: (conflict) =>
      readable.item(conflict.itemMasterId) &&
      versionsOf(conflict).every(readable.item) &&
      branchesOf(conflict).every(readable.branch),
    line: readable.item,
  }
}

export interface ConflictsForViewer extends Omit<
  ConflictDetectionResult,
  'conflicts'
> {
  conflicts: Array<EnrichedItemConflict>
  summary: ConflictDetectionResult['summary'] & {
    reviewedWarnings: number
    unreviewedWarnings: number
  }
  hasRestricted: boolean
}

export async function conflictsForViewer(
  changeOrderId: string,
  userId: string,
): Promise<ConflictsForViewer> {
  const reach = await reachOf(userId, changeOrderId)
  const result =
    await ConflictDetectionService.detectConflictsForChangeOrder(changeOrderId)
  // Before anything is left out: whether a review still stands is judged by
  // everything the conflict says
  const enriched = await ConflictReviewService.enrichConflictsWithReviewStatus(
    changeOrderId,
    result.conflicts,
  )
  const warnings = enriched.filter(({ severity }) => severity === 'warning')
  const reviewedWarnings = warnings.filter(
    (conflict) => conflict.isReviewed && !conflict.needsReReview,
  ).length

  const readable = await readableConflicts(reach, result.conflicts)
  let withheld = false
  const conflicts = enriched.flatMap((conflict) => {
    if (!readable.conflict(conflict)) {
      withheld = true
      return []
    }
    const fieldConflicts = conflict.fieldConflicts.filter(
      ({ lineItemMasterId: named }) => !named || readable.line(named),
    )
    if (fieldConflicts.length < conflict.fieldConflicts.length) withheld = true
    return [{ ...conflict, fieldConflicts }]
  })

  return {
    ...result,
    conflicts,
    summary: {
      ...result.summary,
      reviewedWarnings,
      unreviewedWarnings: warnings.length - reviewedWarnings,
    },
    hasRestricted: reach.hasRestricted || withheld,
  }
}

/**
 * The conflict a reader names, as it was detected, or undefined — also when
 * there is one they may not be shown.
 */
export async function findConflictForViewer(
  changeOrderId: string,
  userId: string,
  isNamed: (conflict: ItemConflict) => boolean,
): Promise<ItemConflict | undefined> {
  const reach = await reachOf(userId, changeOrderId)
  const { conflicts } =
    await ConflictDetectionService.detectConflictsForChangeOrder(changeOrderId)
  const named = conflicts.filter(isNamed)
  const readable = await readableConflicts(reach, named)
  return named.find(readable.conflict)
}

export async function conflictReviewsForViewer(
  changeOrderId: string,
  userId: string,
): Promise<{ reviews: Array<ConflictReview>; hasRestricted: boolean }> {
  const reach = await reachOf(userId, changeOrderId)
  const all =
    await ConflictReviewService.getReviewsForChangeOrder(changeOrderId)
  const readable = await readableAmong(reach, {
    items: all.map((review) => review.itemMasterId),
  })
  const reviews = all.filter((review) => readable.item(review.itemMasterId))
  return {
    reviews,
    hasRestricted: reach.hasRestricted || reviews.length < all.length,
  }
}

// ============================================================================
// Branch history
// ============================================================================

export async function branchHistoryForViewer(
  changeOrderId: string,
  userId: string,
): Promise<ChangeOrderBranchHistory & { hasRestricted: boolean }> {
  const reach = await reachOf(userId, changeOrderId)
  const history =
    await ChangeOrderBranchHistoryService.getTimeline(changeOrderId)
  const isReadable = ({ designId }: { designId: string }) =>
    reach.design(designId)
  return {
    ...history,
    ecoBranches: history.ecoBranches.filter(isReadable),
    splitPoints: history.splitPoints.filter(isReadable),
    hasRestricted: reach.hasRestricted,
  }
}

/**
 * The graph of one design's branch. A design the reader may not open is not
 * among those offered, and asking for it by id is refused.
 */
export async function branchGraphForViewer(
  changeOrderId: string,
  userId: string,
  options: { designId?: string | null; limit?: number },
): Promise<ChangeOrderBranchGraph & { hasRestricted: boolean }> {
  const reach = await reachOf(userId, changeOrderId)
  if (options.designId && !reach.design(options.designId)) {
    throw new PermissionDeniedError('design', 'read')
  }
  return {
    ...(await ChangeOrderBranchHistoryService.getGraph(changeOrderId, {
      ...options,
      mayShow: reach.design,
    })),
    hasRestricted: reach.hasRestricted,
  }
}
