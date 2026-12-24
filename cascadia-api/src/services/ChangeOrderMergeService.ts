// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm'
import { changeActionSchema } from '@cascadia/commons/items/types/change-order'
import {
  BRANCH_TYPES,
  TAG_TYPES,
} from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notWorkingRevision } from '../db/filters'
import { withSerializableRetry } from '../db/retry'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  changeOrders,
  itemRelationships,
  items,
  lifecycleInstances,
  software,
  vaultFiles,
} from '../db/schema'
import {
  ConflictError,
  InternalError,
  MergeConflictError,
  NotFoundError,
  ValidationError,
} from '../errors'
import {
  DESIGN_RELEASED,
  ITEM_OBSOLETED,
  ITEM_RELEASED,
  publishDomainEvent,
} from '../events'
import { isBranchProtectionExempt } from '../items/branch-protection'
import { holdInOrder } from '../items/hold-content'
import { affirmationOf, carryAffirmation } from '../items/trace-affirmation'
import { copyTypeSpecificData } from '../items/type-handlers/copy'
import '../items/type-handlers/init'
import { ItemService } from '../items/services/ItemService'
import {
  ItemRelationshipService,
  carriedEdgeColumns,
} from '../items/services/ItemRelationshipService'
import { ChangeOrderService } from '../items/services/ChangeOrderService'
import { FileService } from '../vault/services/FileService'
import { ThreadCacheService } from './ThreadCacheService'
import { BranchService } from './BranchService'
import { CommitService } from './CommitService'
import { ConflictDetectionService } from './ConflictDetectionService'
import { CrossDesignReferenceService } from './CrossDesignReferenceService'
import { DesignService } from './DesignService'
import { LifecycleService } from './LifecycleService'
import { mergedDesignObservers } from './merge-observers'
import { ReleaseHookRegistry } from './release-hooks'
import { RevisionService } from './RevisionService'
import { TraceImpactService } from './TraceImpactService'
import {
  FOREIGN_BRANCH_ITEM,
  assertBranchHoldsOwnItems,
  findForeignBranchItems,
} from './design-boundary'
import {
  duplicateReason,
  findDuplicatesOnMain,
  releaseActsOn,
  useMainsOnRelease,
  usesMains,
} from './duplicate-usages'
import { followDrafts, removeLines } from './first-release'
import {
  findForeignDraftsListed,
  listedForeignDraftReason,
} from './foreign-drafts'
import { linesOf } from './item-structure'
import { linesLost } from './line-merge'
import { assertLinesLeadToMain, linesToNowhere } from './line-targets'
import { mainVersions } from './main-version'
import { withWhatIsReleased } from './released-already'
import { contentOf, fieldsThatDiffer } from './version-content'
import {
  describeFilesLeftBehind,
  filesOnSharedRows,
  removeSupersededFiles,
  untouchedCopies,
  withdrawUnneededCopies,
} from './working-copy'
import { releaseBranchLocks } from './checkout-locks'
import type { TraceImpact } from './TraceImpactService'
import type { FileOnSharedRow } from './working-copy'
import type { DesignReleasedPayload } from '../events'
import type { TransactionClient } from '../db'
import type { ResolvedActionStates } from './LifecycleService'
import type { RevisionScheme } from '@cascadia/commons/types/lifecycle'
import type { UpstreamChangeItem } from '@cascadia/commons/thread/upstream'
import type { commits } from '../db/schema'
import type {
  ChangeAction,
  ChangeOrder,
} from '@cascadia/commons/items/types/change-order'
import type {
  MergeConflict,
  ReleaseFieldChange,
  ReleaseLineChange,
} from '@cascadia/commons/services/types/conflicts'
import { serviceLogger } from '@/logging/logger'
import { takeFirst } from '@/db/take-first'
import { parseBaselineReleaseRevision } from '@/import/baseline-revision'

/**
 * How often a release starts again when something else moved what it holds.
 * Every release of a design and every commit on the branches it merges does
 * that once, so this is how many of them one release can have ahead of it.
 */
const RELEASE_RETRIES = 10
const RELEASE_PAUSE_MS = 400

// ============================================
// Types
// ============================================

export interface MergeResult {
  mergeCommit: typeof commits.$inferSelect
  revisionsAssigned: Record<string, string> // itemNumber -> newRevision
  itemsMerged: number
  itemsAdded: number
  itemsDeleted: number
  /** What this merge changed, as notified to MBOMs derived from the design. */
  changedItems: Array<UpstreamChangeItem>
}

export interface ChangeOrderMergeResult {
  changeOrder: typeof items.$inferSelect
  designs: Array<{
    designId: string
    designName: string
    mergeResult: MergeResult
  }>
  totalRevisionsAssigned: number
}
// Wire types live in commons so the web can name them; re-exported so
// server callers keep importing them from here.
export type {
  MergeConflict,
  ReleaseFieldChange,
  ReleaseLineChange,
} from '@cascadia/commons/services/types/conflicts'

export interface MergeValidation {
  canMerge: boolean
  conflicts: Array<MergeConflict>
  warnings: Array<string>
  /**
   * Main's item for each item the branch adds and the release will not, by the
   * master of the branch's.
   */
  replacedByMains: Map<string, typeof items.$inferSelect>
}

export interface ReleasePreviewItem {
  itemId: string
  itemNumber: string
  currentRevision: string
  newRevision: string
  changeType: 'added' | 'modified' | 'deleted'
  /**
   * What the release takes away from the item's lines on main: those it
   * removes and those it changes. On a revised item only.
   */
  lineChanges?: Array<ReleaseLineChange>
  /**
   * The fields the release changes on main. On a revised item only, and
   * against main as it is now: the branch may have started from an older
   * version of the item than main holds.
   */
  fieldChanges?: Array<ReleaseFieldChange>
}

export interface ReleasePreview {
  designs: Array<{
    designId: string
    designName: string
    items: Array<ReleasePreviewItem>
    /** Conflicts for this specific design/branch */
    conflicts: Array<MergeConflict>
  }>
  totalItems: number
  canRelease: boolean
  validationIssues: Array<string>
  /** All conflicts across all designs */
  allConflicts: Array<MergeConflict>
  /**
   * The release already ran: the change order's workflow finished in a
   * releasing final state, or one of its designs is recorded merged. Whatever
   * is still to merge — nothing, unless a release failed part way through —
   * is in `designs` as usual, so a closed change order previews empty rather
   * than predicting its own release a second time.
   */
  alreadyReleased: boolean
  /**
   * The trace claims the release will leave suspect — the working copies'
   * claims nobody affirmed on the branch, and every claim affirmed against a
   * row the release supersedes. Computed by `TraceImpactService` with the
   * live suspect rule, so the count here is the count read back afterwards.
   */
  traceImpact: TraceImpact
}

/** One sentence of `validationIssues`, and what it speaks of. */
export interface ReleaseIssue {
  message: string
  /** Every design whose content the sentence is about or names. */
  designIds: Array<string | null>
  /** It is a reason for `canRelease` to be false, not a remark. */
  blocks: boolean
}

/**
 * The preview of the whole release, whoever asks. A reader gets it through
 * `releasePreviewForViewer`, which needs to know what each sentence is about.
 */
export interface WholeReleasePreview extends ReleasePreview {
  issues: Array<ReleaseIssue>
}

/**
 * Whether a stored `change_action` is one this build still acts on.
 *
 * `add` and `remove` were retired: they never did anything at merge, and BOM
 * membership is a branch edit that the merge releases with the branch. Rows
 * written before that stay in the database, so every release loop skips what it
 * does not recognise rather than throwing — they were inert then and stay inert
 * now, which is the same outcome without a failed release.
 */
function isKnownChangeAction(action: string): action is ChangeAction {
  return changeActionSchema.safeParse(action).success
}

/**
 * The change order named with its kind — "MCO-001 (MCO)" — for the text a
 * release leaves behind: the release and merge commits, the baseline tag,
 * the superseded-PDF watermark. Every one of them said "ECO" for every kind
 * of change order; existing rows keep their text.
 */
function releaseLabel(changeOrder: {
  itemNumber?: string | null
  changeType?: string | null
}): string {
  const number = changeOrder.itemNumber ?? 'change order'
  return changeOrder.changeType
    ? `${number} (${changeOrder.changeType})`
    : number
}

/** A change order's association with one design, as `getChangeOrderDesigns` returns it. */
type ChangeOrderDesignRecord = Awaited<
  ReturnType<typeof ChangeOrderService.getChangeOrderDesigns>
>[number]

/** One item a release recorded, for the design's release commit. */
interface ReleasedItem {
  itemId: string
  /** The version this one supersedes; null when the row stayed current. */
  previousItemId: string | null
  masterId: string
  itemType: string
  itemNumber: string | undefined
  name: string | null
  changeType: 'added' | 'modified' | 'deleted'
  /** The revision the item carried before this release. */
  previousRevision: string
  newRevision?: string
  /** The affected-item action that produced the entry. */
  action: 'revise' | 'release' | 'promote' | 'obsolete'
}

interface ReleasedItemsForDesign {
  items: Array<ReleasedItem>
  designName?: string
}

// ============================================
// ChangeOrderMergeService
// ============================================

/**
 * The item a change action acts on: the fields the action reads. Both
 * release passes hold one from `ItemService.findById`, the preview holds the
 * raw row `getAffectedItems` attaches.
 */
interface ActionableItem {
  id: string
  masterId: string
  itemNumber: string
  itemType: string
  state: string
  revision: string
  designId?: string | null
  /**
   * Read by the release facts rather than by any action. Optional because the
   * preview's row comes from `getAffectedItems`, which does not carry it.
   */
  name?: string | null
}

/**
 * What one change action does to one affected item — or, on a dry run,
 * would do. `applyChangeAction` is the single authority: both release passes
 * act through it and `previewMerge` reports through it, so the preview a
 * reviewer approves from and the release that follows cannot disagree.
 */
type ChangeActionOutcome =
  /** The lifecycle refuses the action from the item's current state */
  | { kind: 'invalid'; error: string }
  /** Already done, or the mapping resolves to nothing: no write, nothing to report */
  | { kind: 'noop' }
  | {
      kind: 'applied'
      /** The row current for the master afterwards — a new row for `revise` */
      itemId: string
      itemNumber: string
      /** The revision acted on: for a `revise`, main's current, not the pinned row's */
      currentRevision: string
      newRevision: string
      changeType: 'added' | 'modified' | 'deleted'
      /** Counted in the release's `totalRevisionsAssigned` */
      assignedRevision: boolean
    }

/** Record an item a release pass released, under the design it released on. */
function trackReleasedItem(
  byDesign: Map<string, ReleasedItemsForDesign>,
  designId: string | null | undefined,
  entry: ReleasedItem,
): void {
  if (!designId) return
  const existing = byDesign.get(designId) ?? { items: [] }
  existing.items.push(entry)
  byDesign.set(designId, existing)
}

/** What a release pass records for an item `applyChangeAction` applied. */
function releasedEntry(
  item: ActionableItem,
  outcome: Extract<ChangeActionOutcome, { kind: 'applied' }>,
  action: ChangeAction,
): ReleasedItem {
  return {
    itemId: outcome.itemId,
    previousItemId: outcome.itemId === item.id ? null : item.id,
    masterId: item.masterId,
    itemType: item.itemType,
    itemNumber: outcome.itemNumber,
    name: item.name ?? null,
    changeType: outcome.changeType,
    // Empty for an item released at its first revision, as on the branch-merge
    // arm: what it held before was a working marker, not a revision anything
    // was released at.
    previousRevision:
      outcome.newRevision &&
      RevisionService.isWorkingRevision(outcome.currentRevision)
        ? ''
        : outcome.currentRevision,
    newRevision: outcome.newRevision,
    action,
  }
}

/**
 * Service for change order merge/release workflow.
 * Handles merging ECO branches to main with revision letter assignment.
 * Works with all change order types (ECO, ECN, Deviation, MCO).
 */
export class ChangeOrderMergeService {
  /**
   * WI-4.4: verify the change order's Driving lifecycle is an authorized
   * driver of every Driven lifecycle its state-changing affected items
   * belong to. `drivers` is an allow-list on the Driven side; an empty
   * list is permissive. Without a workflow instance no Driving lifecycle
   * is acting, so there is nothing to gate.
   */
  private static async assertDriverAuthorized(
    changeOrderId: string,
  ): Promise<void> {
    const instance = (
      await db
        .select({
          workflowDefinitionId: lifecycleInstances.workflowDefinitionId,
        })
        .from(lifecycleInstances)
        .where(eq(lifecycleInstances.itemId, changeOrderId))
        .orderBy(desc(lifecycleInstances.startedAt))
        .limit(1)
    )[0]
    const drivingLifecycleId = instance?.workflowDefinitionId
    if (!drivingLifecycleId) return

    const affectedItems =
      await ChangeOrderService.getAffectedItems(changeOrderId)

    // One read for every affected item rather than one per iteration. Kept in
    // the affected-items order so the item named in the error below is still
    // the first offending one.
    const affectedItemIds = affectedItems
      .map((a) => a.affectedItemId)
      .filter((id): id is string => Boolean(id))
    if (affectedItemIds.length === 0) return

    const itemsById = new Map(
      (
        await db
          .select({
            id: items.id,
            itemType: items.itemType,
            itemNumber: items.itemNumber,
          })
          .from(items)
          .where(inArray(items.id, affectedItemIds))
      ).map((row) => [row.id, row]),
    )

    const checkedTypes = new Set<string>()
    for (const affected of affectedItems) {
      if (!affected.affectedItemId) continue

      const item = itemsById.get(affected.affectedItemId)
      if (!item || checkedTypes.has(item.itemType)) continue
      checkedTypes.add(item.itemType)

      const lifecycle = await LifecycleService.getLifecycleForItemType(
        item.itemType,
      )
      if (!lifecycle) continue

      const allowed = await LifecycleService.canDriverActOnLifecycle(
        drivingLifecycleId,
        lifecycle.id,
      )
      if (!allowed) {
        throw new ValidationError(
          `Cannot release ${item.itemNumber}: this change order's workflow is not an authorized driver of the ${item.itemType} lifecycle ("${lifecycle.name}")`,
        )
      }
    }
  }

  /**
   * Refuse to release branch content that the change order does not list.
   *
   * The merge releases branch content (`branch_items.changeType`), while
   * reviewers approve the affected-items list. Nothing structurally tied the
   * two, so an item edited directly on an ECO branch - the item checkout
   * routes and the checkout dialog reach it without going through the change
   * order at all - would be revised and released without ever appearing in
   * the reviewed scope.
   *
   * Checkout now registers affected items as it goes, so this is the backstop
   * for content that predates that or arrived some other way. It is
   * deliberately one-directional: affected items with no branch content are
   * normal (obsolete, promote and release change state without branch
   * content), but branch content with no affected item is not.
   *
   * Asked before the first branch merges, and again by each merge in its own
   * transaction, about what it is going to release.
   */
  private static async assertScopeMatchesBranchContent(
    changeOrderId: string,
    tx?: TransactionClient,
  ): Promise<void> {
    const unlisted = await this.findUnlistedBranchContent(changeOrderId, tx)
    if (unlisted.length === 0) return

    throw new ValidationError(
      `Cannot release: ${this.describeUnlistedBranchContent(unlisted)} ` +
        'Releasing would apply changes that were never reviewed. Add them to ' +
        'the change order, or discard the branch changes.',
      undefined,
      { operation: 'merge', resource: 'ChangeOrder' },
    )
  }

  /**
   * Branch content this change order does not list as an affected item.
   *
   * Shared by the release-time assertion above and the release preview, so
   * the panel a reviewer reads before approving reports exactly what the
   * merge will refuse. Discovering this only at release meant an ECO had
   * already been through review before anyone learned its scope was short.
   */
  private static async findUnlistedBranchContent(
    changeOrderId: string,
    tx?: TransactionClient,
  ): Promise<
    Array<{
      itemMasterId: string
      identifier: string
      /** The design of the branch, and the item's own: one, normally. */
      designIds: Array<string | null>
    }>
  > {
    const client = tx ?? db
    const ecoDesigns = await ChangeOrderService.getChangeOrderDesigns(
      changeOrderId,
      tx,
    )
    const designIdByBranch = new Map(
      ecoDesigns.flatMap((d) =>
        d.branchId ? [[d.branchId, d.designId] as const] : [],
      ),
    )
    const branchIds = [...designIdByBranch.keys()]
    if (branchIds.length === 0) return []

    const changedOnBranches = await client
      .select()
      .from(branchItems)
      .where(
        and(
          inArray(branchItems.branchId, branchIds),
          isNotNull(branchItems.changeType),
        ),
      )
    if (changedOnBranches.length === 0) return []

    const affectedItems = await ChangeOrderService.getAffectedItems(
      changeOrderId,
      tx,
    )
    const listedMasterIds = new Set(
      affectedItems
        .map((a) => a.affectedItemMasterId)
        .filter((id): id is string => Boolean(id)),
    )

    const notListed = changedOnBranches.filter(
      (c) => !listedMasterIds.has(c.itemMasterId),
    )
    // Copies of items that were only opened are left out: `merge` takes them
    // off before it begins. Not inside the merge's own transaction, where one
    // still there was opened since, and would be released with the rest.
    const unneeded = tx
      ? new Set<string>()
      : await untouchedCopies(notListed, { unneeded: true })
    const unlisted = notListed.filter((c) => !unneeded.has(c.id))
    if (unlisted.length === 0) return []

    // One read for the lot rather than one each.
    const itemIds = unlisted
      .map((row) => row.currentItemId)
      .filter((id): id is string => Boolean(id))
    const itemsById = new Map(
      itemIds.length > 0
        ? (
            await client
              .select({
                id: items.id,
                itemNumber: items.itemNumber,
                designId: items.designId,
              })
              .from(items)
              .where(inArray(items.id, itemIds))
          ).map((row) => [row.id, row])
        : [],
    )

    return unlisted.map((row) => {
      const item = row.currentItemId
        ? itemsById.get(row.currentItemId)
        : undefined
      const designId = designIdByBranch.get(row.branchId)!
      return {
        itemMasterId: row.itemMasterId,
        identifier: item?.itemNumber || row.itemMasterId,
        designIds:
          item && item.designId !== designId
            ? [designId, item.designId]
            : [designId],
      }
    })
  }

  /** One sentence naming at most ten of them, for an error or a preview. */
  private static describeUnlistedBranchContent(
    unlisted: Array<{ identifier: string }>,
  ): string {
    const named = unlisted.slice(0, 10)
    return (
      `${unlisted.length} item(s) changed on this change order's branches ` +
      `are not in its affected items list ` +
      `(${named.map((u) => u.identifier).join(', ')}` +
      `${unlisted.length > named.length ? ', …' : ''}).`
    )
  }

  /**
   * What a `promote` does to an item: the state it enters and the revision it
   * carries there, honouring the promote mapping's reset override, the target
   * phase's `resetRevisionOnEntry`, and that phase's revision scheme.
   *
   * Delegates to `LifecycleService.resolveActionTarget`, which is the single
   * authority — the same one the intake dialogs and the affected-items list
   * now predict from, so what a user is shown before approving is what the
   * merge does.
   */
  private static async resolvePromote(item: {
    itemType: string
    revision: string
  }): Promise<{
    toState: string
    revision: string
    assignedRevision: boolean
  } | null> {
    const target = await LifecycleService.resolveActionTarget(
      item.itemType,
      'promote',
      item.revision,
    )
    if (!target) return null

    return {
      toState: target.toState,
      revision: target.revision,
      assignedRevision: target.assignsRevision,
    }
  }

  /**
   * The revision an item's first release assigns, whether a branch added it,
   * changed it or only lists it: the one approved on its affected-item row,
   * else the first of its scheme.
   *
   * An approved revision is an item's first or it is a mistake: one that has
   * been released before, or carries a formal revision, refuses it.
   */
  private static async firstRevision(
    item: { masterId: string; itemNumber: string; revision: string },
    scheme: RevisionScheme | undefined,
    approved: string | undefined,
    tx?: TransactionClient,
  ): Promise<string> {
    if (!approved) return RevisionService.getInitialRevision(scheme)
    if (!RevisionService.isWorkingRevision(item.revision)) {
      throw new ValidationError(
        `Initial revision override ${approved} cannot be applied to ${item.itemNumber}, which already carries formal revision ${item.revision}`,
      )
    }
    const priorRelease = await this.formalRevisionInLineage(item.masterId, tx)
    if (priorRelease) {
      throw new ValidationError(
        `Initial revision override ${approved} cannot be applied to ${item.itemNumber}, which already has formal release ${priorRelease}`,
      )
    }
    return parseBaselineReleaseRevision(approved, scheme, {
      field: 'initialRevisionOverride',
      operation: 'releaseInitialRevisionOverride',
    })
  }

  /**
   * The released revision a `modified` branch item is based on, and the one
   * releasing it will assign.
   *
   * The merge and `previewMerge` both have to answer this and answered it
   * separately, so the preview was free to be wrong — and was. It bumped
   * whatever revision the branch row happened to carry, which for a
   * checked-out working copy is the branch placeholder (`-d370051d`): the
   * preview promised "A" for an item main already held at A and the release
   * then took to B. Main's current revision is the only correct base, because
   * another change order may have released a newer one since this branch was
   * cut.
   *
   * An item main holds only as a draft has no revision to go on from: this is
   * its first release (`firstRevision`), edited on the branch or not.
   */
  private static async resolveModifiedRevision(
    item: { masterId: string; itemNumber: string; revision: string },
    mainBranchId: string,
    scheme: RevisionScheme | undefined,
    approved: string | undefined,
    tx?: TransactionClient,
  ): Promise<{
    baseRevision: string | null
    newRevision: string
    isFirstRelease: boolean
  }> {
    // Not a working copy: the legacy path releases the branch row itself, so
    // its own revision is what gets bumped.
    let baseRevision: string | null = item.revision
    if (RevisionService.isWorkingRevision(item.revision)) {
      const run = tx ?? db
      const mainCurrentItem = await run
        .select({ item: items })
        .from(branchItems)
        .innerJoin(items, eq(branchItems.currentItemId, items.id))
        .where(
          and(
            eq(branchItems.branchId, mainBranchId),
            eq(branchItems.itemMasterId, item.masterId),
          ),
        )
        .limit(1)
        .then((r) => r.at(0)?.item)

      // Main may not track the master at all. Released rows that never passed
      // through a merge — a baseline import, a seed — carry their revision on
      // the row without a main `branch_items` entry. Falling straight through
      // to the scheme's start then minted B for an item imported at C: a
      // revision *behind* the one it superseded. The version in service is the
      // base instead; working copies are never `isCurrent` and never carry a
      // released revision, so neither can be mistaken for it.
      baseRevision =
        mainCurrentItem?.revision ??
        (await run
          .select({ revision: items.revision })
          .from(items)
          .where(
            and(
              eq(items.masterId, item.masterId),
              eq(items.isCurrent, true),
              notWorkingRevision(),
            ),
          )
          .limit(1)
          .then((r) => r.at(0)?.revision)) ??
        // Nothing in service, though something was once: it goes on from there
        (await this.formalRevisionInLineage(item.masterId, tx))
    }

    const isFirstRelease =
      !baseRevision || RevisionService.isWorkingRevision(baseRevision)
    return {
      baseRevision,
      isFirstRelease,
      newRevision:
        // An approved first revision is asked about either way, so that one
        // the item can no longer take is refused rather than passed over
        isFirstRelease || approved
          ? await this.firstRevision(item, scheme, approved, tx)
          : RevisionService.getNextRevision(baseRevision!, scheme),
    }
  }

  /**
   * The version of a master in service — what an affected-item action acts
   * on — or the listed row itself when the master has no current version.
   *
   * `change_order_affected_items.affected_item_id` pins the item *row* that
   * was current when the item was added to the change order, which can be
   * months old: another change order may have released the master since.
   * Acting on the pinned row minted a `revise` a letter main already held —
   * or one below it — would have created the new version from content a
   * later release replaced, and, once the replaced version is retired into
   * the old-version state, refuses the action outright for a state the
   * version in service is not in.
   *
   * `isCurrent` is what marks the released version of a master: every writer
   * maintains it (`supersedePriorVersions`, `ItemService.revise`, the branch
   * merge), a working copy is created with it false and only takes it at
   * release, and `trackOnMain` copies it *into* main's `branch_items` — so
   * main's tracking row is derived from this, never the other way round.
   * That is why this asks the row and `resolveModifiedRevision` asks main's
   * `branch_items`: the branch path holds a branch row and needs main's
   * counterpart to compare it against, while the affected-item path holds no
   * branch row and wants only "the current version of this master". The two
   * never answer for the same master: `applyRemainingActions` skips what the
   * branch merge handled, and the preview dedupes on `seenMasterIds`.
   *
   * Call it before anything that clears `isCurrent` for the master —
   * `supersedePriorVersions`, `ItemService.revise` — or it reads the state
   * this release is in the middle of writing.
   */
  private static async currentVersion(
    item: ActionableItem,
    tx?: TransactionClient,
  ): Promise<ActionableItem> {
    const current = await (tx ?? db)
      .select({
        id: items.id,
        masterId: items.masterId,
        itemNumber: items.itemNumber,
        itemType: items.itemType,
        state: items.state,
        revision: items.revision,
        designId: items.designId,
        name: items.name,
      })
      .from(items)
      .where(and(eq(items.masterId, item.masterId), eq(items.isCurrent, true)))
      .limit(1)
      .then((r) => r.at(0))

    return current ?? item
  }

  /**
   * Find the latest formal revision in a master's lineage.
   *
   * An imported initial revision is valid only when it really is the first
   * release. This is deliberately checked again inside the release
   * transaction: validation performed while editing the ECO can become stale
   * if another ECO releases the same master before this one merges.
   */
  private static async formalRevisionInLineage(
    masterId: string,
    tx?: TransactionClient,
  ): Promise<string | null> {
    return (
      (await (tx ?? db)
        .select({ revision: items.revision })
        .from(items)
        .where(and(eq(items.masterId, masterId), notWorkingRevision()))
        .orderBy(desc(items.createdAt))
        .limit(1)
        .then((rows) => rows.at(0)?.revision)) ?? null
    )
  }

  /**
   * Retire the versions of a master that are currently in service — keeping
   * one, or none when the replacement does not exist yet.
   *
   * Scoped to `isCurrent = true` rather than every row of the master. An
   * unscoped update rewrote historical Obsolete revisions back to Superseded,
   * and overwrote parallel ECOs' in-flight working copies — those are
   * `isCurrent = false` and must not be touched while they are still being
   * edited. It also has to cover whatever is current rather than just the
   * version a branch forked from: when another ECO released in between,
   * clearing only the fork point left two `isCurrent` rows for one master, and
   * every `isCurrent = true … limit(1)` reader then picked arbitrarily between
   * two released revisions.
   *
   * When the lifecycle names no superseded state the prior version keeps its
   * own state and merely stops being current. The branchless path used to force
   * the literal 'Superseded' here while the branch path did not, so the two
   * disagreed for any lifecycle that does not name one.
   */
  private static async supersedePriorVersions(
    itemMasterId: string,
    keepItemId: string | null,
    supersededState: string | null,
    tx: TransactionClient,
  ): Promise<void> {
    await tx
      .update(items)
      .set({
        isCurrent: false,
        ...(supersededState ? { state: supersededState } : {}),
      })
      .where(
        and(
          eq(items.masterId, itemMasterId),
          eq(items.isCurrent, true),
          ...(keepItemId ? [ne(items.id, keepItemId)] : []),
        ),
      )
  }

  /**
   * Apply one affected item's change action — or, on a dry run, work out
   * what applying it would do — and say what happened.
   *
   * The one authority for release, revise, obsolete and promote. Both release
   * passes act through it and `previewMerge` reports through it. Before, the
   * two passes and the preview each implemented the four actions, and
   * disagreed: a branchless `revise` stamped the version it replaced with the
   * revise mapping's old-version state on one pass and not the other, and the
   * preview left out the revisions and promotions the second pass applies.
   *
   * Idempotent by construction, because the release is retryable and a
   * concurrent release of the same master is retried from a fresh snapshot:
   * an item already in the action's target state is a noop, except that a
   * `release` still owes a working-revision item its letter.
   *
   * Every action acts on the master's *current* version (`currentVersion`),
   * not on the row pinned when the item was added to the change order. A
   * `revise` with no branch content retires that version into the old-version
   * state, the way the branch merge does, and creates the new version from it.
   *
   * ECO release is the one writer allowed to set lifecycle-controlled fields
   * (state/revision/isCurrent) through ItemService.update, and it bypasses
   * branch protection: the approval process already validated and authorized
   * the changes. It also skips the per-item design-access check —
   * authorization for a release is decided once, on the ECO, and a legitimate
   * releaser may reach only a subset of a multi-design ECO's designs
   * (resolveChangeOrderDesignScope), so re-asking per item would fail releases that
   * are entirely valid.
   *
   * Every write takes `tx`; a dry run writes nothing.
   */
  private static async applyChangeAction(
    action: ChangeAction,
    pinned: ActionableItem,
    states: ResolvedActionStates,
    run:
      | { dryRun: true; initialRevisionOverride?: string | null }
      | {
          dryRun?: false
          userId: string
          tx: TransactionClient
          /** Carried for the per-item release fact this emits. */
          changeOrderId: string
          initialRevisionOverride?: string | null
        },
  ): Promise<ChangeActionOutcome> {
    const write = run.dryRun ? null : run
    // The version in service is what the action acts on — not the row pinned
    // when the item was added, which a later release may have replaced
    const item = await this.currentVersion(pinned, write?.tx)
    const writeOptions = (tx: TransactionClient) => ({
      bypassBranchProtection: true,
      allowLifecycleFields: true,
      skipAccessCheck: true,
      tx,
    })
    // A null here means the lifecycle stopped defining the action between
    // intake and release — surface that as the validation failure it is
    // rather than writing a null state
    const undefinedAction = (): ChangeActionOutcome => ({
      kind: 'invalid',
      error: `The ${item.itemType} lifecycle no longer defines a "${action}" action; remove the affected item or restore the mapping`,
    })

    if (
      run.initialRevisionOverride &&
      (action !== 'release' ||
        !RevisionService.isWorkingRevision(item.revision))
    ) {
      return {
        kind: 'invalid',
        error:
          action !== 'release'
            ? 'An initial revision override is valid only for the release action'
            : `Initial revision override ${run.initialRevisionOverride} cannot be applied because the item already carries formal revision ${item.revision}`,
      }
    }

    if (run.initialRevisionOverride) {
      const priorRelease = await this.formalRevisionInLineage(
        item.masterId,
        write?.tx,
      )
      if (priorRelease) {
        return {
          kind: 'invalid',
          error: `Initial revision override ${run.initialRevisionOverride} cannot be applied because this item already has formal release ${priorRelease}`,
        }
      }
    }

    const validation = await LifecycleService.canApplyAction(
      item.itemType,
      item.state,
      action,
    )
    const targetState = await LifecycleService.getTargetState(
      item.itemType,
      action,
    )
    const alreadyInTarget = targetState !== null && item.state === targetState
    if (!validation.valid) {
      if (!alreadyInTarget) {
        return {
          kind: 'invalid',
          error:
            validation.error ??
            `Cannot apply "${action}" to an item in "${item.state}"`,
        }
      }
      // Already where the action would put it: nothing to redo — unless it
      // is a release that still owes the item its revision letter
      if (
        action !== 'release' ||
        !RevisionService.isWorkingRevision(item.revision)
      ) {
        return { kind: 'noop' }
      }
    }

    const outcome = await (async (): Promise<ChangeActionOutcome> => {
      switch (action) {
        case 'release': {
          const toState = states.releaseState
          if (toState === null) return undefinedAction()
          // The initial letter if the item has never carried a real revision
          const needsRevision = RevisionService.isWorkingRevision(item.revision)
          let newRevision = item.revision
          if (needsRevision) {
            try {
              newRevision = run.initialRevisionOverride
                ? parseBaselineReleaseRevision(
                    run.initialRevisionOverride,
                    states.revisionScheme,
                    {
                      field: 'initialRevisionOverride',
                      operation: 'releaseInitialRevisionOverride',
                    },
                  )
                : RevisionService.getInitialRevision(states.revisionScheme)
            } catch (error) {
              return {
                kind: 'invalid',
                error:
                  error instanceof Error
                    ? error.message
                    : 'Invalid initial revision override',
              }
            }
          }
          const updates: { state?: string; revision?: string } = {}
          if (item.state !== toState) updates.state = toState
          if (needsRevision) updates.revision = newRevision
          if (Object.keys(updates).length === 0) return { kind: 'noop' }

          if (write) {
            await ItemService.update(
              item.id,
              updates,
              write.userId,
              writeOptions(write.tx),
            )
          }
          return {
            kind: 'applied',
            itemId: item.id,
            itemNumber: item.itemNumber,
            currentRevision: item.revision,
            newRevision,
            changeType: 'added',
            assignedRevision: true,
          }
        }

        case 'revise': {
          const newVersionState = states.reviseState
          if (newVersionState === null) return undefinedAction()
          const baseRevision = item.revision
          const newRevision = RevisionService.getNextRevision(
            baseRevision,
            states.revisionScheme,
          )
          if (!write) {
            return {
              kind: 'applied',
              itemId: item.id,
              itemNumber: item.itemNumber,
              currentRevision: baseRevision,
              newRevision,
              changeType: 'modified',
              assignedRevision: true,
            }
          }

          // Retire the version in service into the old-version state, then
          // create the new version from it — from main's current content, so
          // a revise pinned a release behind cannot revive what that release
          // replaced
          await this.supersedePriorVersions(
            item.masterId,
            null,
            states.supersededState,
            write.tx,
          )
          const newVersion = await ItemService.revise(
            item.id,
            newRevision,
            write.userId,
            write.tx,
          )
          if (!newVersion.id) {
            throw new InternalError('ItemService.revise returned no row id')
          }
          await ItemService.update(
            newVersion.id,
            { state: newVersionState },
            write.userId,
            writeOptions(write.tx),
          )
          return {
            kind: 'applied',
            itemId: newVersion.id,
            itemNumber: newVersion.itemNumber ?? item.itemNumber,
            currentRevision: baseRevision,
            newRevision,
            changeType: 'modified',
            assignedRevision: true,
          }
        }

        case 'obsolete': {
          const toState = states.obsoleteState
          if (toState === null) return undefinedAction()
          if (item.state === toState) return { kind: 'noop' }

          if (write) {
            await ItemService.update(
              item.id,
              { state: toState },
              write.userId,
              writeOptions(write.tx),
            )
          }
          // Obsoleting keeps whatever revision the item already has
          return {
            kind: 'applied',
            itemId: item.id,
            itemNumber: item.itemNumber,
            currentRevision: item.revision,
            newRevision: item.revision,
            changeType: 'deleted',
            assignedRevision: false,
          }
        }

        case 'promote': {
          // The lifecycle authority; when it resolves to nothing there is
          // nothing to do, and nothing to list
          const promotion = await this.resolvePromote(item)
          if (!promotion) return { kind: 'noop' }
          const updates: { state: string; revision?: string } = {
            state: promotion.toState,
          }
          if (promotion.revision !== item.revision) {
            updates.revision = promotion.revision
          }

          if (write) {
            await ItemService.update(
              item.id,
              updates,
              write.userId,
              writeOptions(write.tx),
            )
          }
          return {
            kind: 'applied',
            itemId: item.id,
            itemNumber: item.itemNumber,
            currentRevision: item.revision,
            newRevision: promotion.revision,
            changeType: 'modified',
            assignedRevision: promotion.assignedRevision,
          }
        }
      }
    })()

    // Whatever happened to the master, main's structure must resolve to the
    // version now in service
    if (write && outcome.kind !== 'invalid') {
      await this.trackOnMain(item, write.tx)
      // Released where it stands, with what this change order attached to it
      if (action === 'release' || action === 'promote') {
        await this.publishFilesAttachedBy(
          write.changeOrderId,
          item.id,
          write.tx,
        )
      }
    }

    // The per-item release fact, from the single authority both release passes
    // act through — rather than at each pass's own tracking call, which is how
    // the release hook came to fire on one arm and not the other. A dry run
    // has no `write` and so cannot reach this, and an item outside any design
    // has no design to report the release against.
    if (write && outcome.kind === 'applied' && item.designId) {
      await this.publishAffectedItemFact(
        write.tx,
        write.changeOrderId,
        write.userId,
        item.designId,
        releasedEntry(item, outcome, action),
      )
    }
    return outcome
  }

  /** Publish what a change order's branches attached to one row of main. */
  private static async publishFilesAttachedBy(
    changeOrderId: string,
    itemId: string,
    tx: TransactionClient,
  ): Promise<void> {
    const attachedOn = await tx
      .selectDistinct({ branchId: branches.id })
      .from(vaultFiles)
      .innerJoin(branches, eq(branches.id, vaultFiles.branchId))
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(branches.changeOrderItemId, changeOrderId),
        ),
      )
    for (const { branchId } of attachedOn) {
      await FileService.promoteFilesToMain(branchId, [itemId], tx)
    }
  }

  /**
   * Publish the files a branch attached to items outside branch protection.
   * Those are edited where they stand, on main's own row, so no released
   * version carries them; the release of the change order is what shows them.
   */
  private static async publishFilesOfItemsEditedInPlace(
    branchId: string,
    tx: TransactionClient,
  ): Promise<void> {
    const attachedTo = await tx
      .selectDistinct({ id: items.id, itemType: items.itemType })
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .where(eq(vaultFiles.branchId, branchId))
    const inPlace: Array<string> = []
    for (const { id, itemType } of attachedTo) {
      if (await isBranchProtectionExempt(itemType)) inPlace.push(id)
    }
    await FileService.promoteFilesToMain(branchId, inPlace, tx)
  }

  /**
   * The per-item fact of an affected-item action — `item.released`, or
   * `item.obsoleted` for the obsolete action — inside the release
   * transaction. Every event of one release carries the change order's id as
   * `correlationId`, so a consumer can group them without parsing payloads.
   */
  private static async publishAffectedItemFact(
    tx: TransactionClient,
    changeOrderId: string,
    userId: string,
    designId: string,
    released: ReleasedItem,
  ): Promise<void> {
    const itemNumber = released.itemNumber ?? ''
    if (released.action === 'obsolete') {
      await publishDomainEvent(tx, ITEM_OBSOLETED, {
        actorId: userId,
        subject: { id: released.itemId, masterId: released.masterId },
        context: { designId },
        correlationId: changeOrderId,
        payload: {
          changeOrderId,
          designId,
          itemId: released.itemId,
          masterId: released.masterId,
          itemType: released.itemType,
          itemNumber,
          name: released.name,
          revision: released.newRevision ?? released.previousRevision,
        },
      })
      return
    }
    await publishDomainEvent(tx, ITEM_RELEASED, {
      actorId: userId,
      subject: { id: released.itemId, masterId: released.masterId },
      context: { designId },
      correlationId: changeOrderId,
      payload: {
        changeOrderId,
        designId,
        itemId: released.itemId,
        masterId: released.masterId,
        itemNumber,
        name: released.name,
        itemType: released.itemType,
        previousRevision: released.previousRevision,
        newRevision: released.newRevision ?? released.previousRevision,
        changeType: released.changeType,
        action: released.action,
      },
    })
  }

  /**
   * Point main's tracking row for the master at its current version, creating
   * the row when the item has never been through a release. The design
   * structure on main resolves through `branch_items`, so a version minted by
   * an affected-item action without this step is invisible there: main keeps
   * pointing at the version it replaced.
   */
  private static async trackOnMain(
    item: { masterId: string; designId?: string | null },
    tx: TransactionClient,
  ): Promise<void> {
    if (!item.designId) return
    const mainBranch = await BranchService.getMainBranch(item.designId, tx)
    if (!mainBranch) return

    const current = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.masterId, item.masterId), eq(items.isCurrent, true)))
      .limit(1)
      .then((r) => r.at(0))
    if (!current) return

    const tracking = await tx
      .select({ id: branchItems.id })
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, mainBranch.id),
          eq(branchItems.itemMasterId, item.masterId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    if (tracking) {
      await tx
        .update(branchItems)
        .set({ currentItemId: current.id })
        .where(eq(branchItems.id, tracking.id))
    } else {
      await tx
        .insert(branchItems)
        .values({
          branchId: mainBranch.id,
          itemMasterId: item.masterId,
          currentItemId: current.id,
          baseItemId: current.id,
          changeType: null,
        })
        .onConflictDoNothing()
    }
  }

  /**
   * Phase 1 — release each ECO branch's content to main.
   *
   * Returns how many branches actually merged, which decides what the later
   * phases still have to do. A branch with no changes is marked skipped rather
   * than failing the release, and one already merged by an earlier attempt is
   * counted without being merged again: the release is retryable by design, and
   * without that guard a retry after a later design failed re-merged the
   * earlier one and bumped its revisions a second time.
   */
  private static async mergeBranches(
    changeOrderId: string,
    userId: string,
    designsWithBranches: Array<ChangeOrderDesignRecord>,
    results: ChangeOrderMergeResult,
  ): Promise<number> {
    let branchesMerged = 0
    for (const changeOrderDesign of designsWithBranches) {
      if (!changeOrderDesign.branchId) continue

      // Already merged on an earlier attempt. The release is retryable by
      // design (a failure leaves the change order pre-final), and this loop
      // is not one transaction — so without this guard a retry after design B
      // failed re-merged design A and bumped its revisions a second time.
      if (changeOrderDesign.mergeStatus === 'merged') {
        serviceLogger.info(
          { changeOrderId, designId: changeOrderDesign.designId },
          'Skipping design already merged by an earlier release attempt',
        )
        branchesMerged++
        continue
      }

      // Validate merge before proceeding. Held checkouts do not block it: the
      // merge checks them in inside its own transaction, so a merge that
      // fails leaves them held.
      const validation = await this.validateMerge(changeOrderDesign.branchId)

      // Check if this is a "no changes" situation vs a real conflict.
      // Keyed on conflictType rather than the reason text, which is a
      // user-facing message and not a discriminator.
      const noChangesConflict = validation.conflicts.some(
        (c) => c.conflictType === 'no_changes',
      )
      const realConflicts = validation.conflicts.filter(
        (c) => c.conflictType !== 'no_changes',
      )

      if (realConflicts.length > 0) {
        // Real conflicts that block the merge
        throw new MergeConflictError(
          `Cannot merge: ${realConflicts.map((c) => c.reason).join(', ')}`,
          {
            changeOrderId,
            branchId: changeOrderDesign.branchId,
            conflicts: realConflicts,
          },
        )
      }

      if (noChangesConflict) {
        // No changes on this branch: nothing to merge, but its working life
        // is over. Its locks are checked in with the status that says so, as
        // a merge would check them in.
        const skippedBranchId = changeOrderDesign.branchId
        const skipped = await db.transaction(async (tx) => {
          await holdInOrder(tx, {
            tracking: eq(branchItems.branchId, skippedBranchId),
            branches: [skippedBranchId],
          })
          // A first save since the check above: there is something to merge
          if (await this.changesOn([skippedBranchId], tx)) return false

          await releaseBranchLocks(
            tx,
            { branchId: skippedBranchId, designId: changeOrderDesign.designId },
            'checked_in',
          )
          await tx
            .update(changeOrderDesigns)
            .set({
              mergeStatus: 'skipped',
              updatedAt: new Date(),
            })
            .where(eq(changeOrderDesigns.id, changeOrderDesign.id))
          return true
        })
        if (skipped) continue
      }

      // Get design details
      const design = await DesignService.getById(changeOrderDesign.designId)

      // Merge branch to main
      const mergeResult = await this.mergeBranchToMain(
        changeOrderDesign.branchId,
        changeOrderId,
        userId,
      )

      // mergeStatus is set inside mergeBranchToMain's transaction, so it
      // commits with the release it records

      results.designs.push({
        designId: changeOrderDesign.designId,
        designName: design?.name || 'Unknown',
        mergeResult,
      })

      // Tell whatever is derived from this design that its source moved
      // (`merge-observers.ts` — a manufacturing BOM, when that module is
      // present). This is the only point that knows an engineering change
      // actually released, so it is where the notification belongs; the
      // owners of what was derived then accept or defer each change on their
      // own schedule.
      for (const observer of mergeResult.changedItems.length > 0
        ? mergedDesignObservers()
        : []) {
        try {
          // Held inline for this wave, deliberately — the third candidate the
          // extension layer did not take. Two reasons, and the second is the
          // real one. It is synchronous today, so moving it would put up to a
          // poll interval between an ECO release and the upstream-changes rows
          // the MBOM review panel reads. And its target shape is not the
          // release payload: the event's item list carries an item id and an
          // action an upstream-change row does not want, and lacks the changed
          // fields it does — so moving it is a payload question wearing a
          // dispatch question's clothes.
          //
          // It therefore keeps the arm-blindness the other two just lost: this
          // call sits on the branch-merge path, so a branchless release
          // notifies no derived MBOM. Recorded rather than smuggled into this
          // stage.
          const notified = await observer.afterMerge({
            designId: changeOrderDesign.designId,
            mergeCommitId: mergeResult.mergeCommit.id,
            changeOrderId,
            changedItems: mergeResult.changedItems,
          })
          if (notified > 0) {
            serviceLogger.info(
              {
                designId: changeOrderDesign.designId,
                notified,
                changeOrderId,
                observer: observer.name,
              },
              'Notified derived designs of upstream change',
            )
          }
        } catch (error) {
          // A notification must never block the release it describes — the
          // change is already merged and valid.
          serviceLogger.warn(
            {
              err: error,
              designId: changeOrderDesign.designId,
              changeOrderId,
              observer: observer.name,
            },
            'Failed to notify derived designs of upstream change',
          )
        }
      }

      results.totalRevisionsAssigned += Object.keys(
        mergeResult.revisionsAssigned,
      ).length
      branchesMerged++
    }
    return branchesMerged
  }

  /** Whether any of these branches changes an item. */
  private static async changesOn(
    branchIds: Array<string>,
    tx: TransactionClient,
  ): Promise<boolean> {
    const changed = await tx
      .select({ id: branchItems.id })
      .from(branchItems)
      .where(
        and(
          inArray(branchItems.branchId, branchIds),
          isNotNull(branchItems.changeType),
        ),
      )
      .limit(1)
    return changed.length > 0
  }

  /**
   * The first step of a branch's release: hold every row it moves, in the
   * order `items/hold-content.ts` gives, and answer what the branch changed.
   *
   * Answered here and not before the transaction. A save, a line or a file
   * that came first makes this fail with a serialization error, and the next
   * attempt reads it; one that comes later waits and then finds its item
   * released. All of it at the start, because a release that meets a
   * colleague's row half way has everything until then to do again.
   */
  private static async holdBranchRelease(
    branch: { id: string; designId: string },
    mainBranchId: string,
    tx: TransactionClient,
  ): Promise<Array<typeof branchItems.$inferSelect>> {
    const tracked = await tx
      .select()
      .from(branchItems)
      .where(eq(branchItems.branchId, branch.id))
    const changed = tracked.filter((row) => row.changeType !== null)
    const itsRows = eq(branchItems.branchId, branch.id)
    const itsMasters = tx
      .select({ masterId: branchItems.itemMasterId })
      .from(branchItems)
      .where(itsRows)
    const itsItems = tx
      .select({ id: branchItems.currentItemId })
      .from(branchItems)
      .where(itsRows)

    // What the release retires, and the parts it nests (step 5b')
    const onMain = await tx
      .select({ id: items.id })
      .from(items)
      .where(
        and(inArray(items.masterId, itsMasters), eq(items.isCurrent, true)),
      )
    const nested = await tx
      .selectDistinct({ id: items.id })
      .from(itemRelationships)
      .innerJoin(items, eq(itemRelationships.targetId, items.id))
      .where(
        and(
          inArray(itemRelationships.sourceId, itsItems),
          eq(itemRelationships.relationshipType, 'BOM'),
          eq(items.designId, branch.designId),
          eq(items.inDesignStructure, true),
        ),
      )

    await holdInOrder(tx, {
      tracking: and(
        inArray(branchItems.branchId, [branch.id, mainBranchId]),
        inArray(branchItems.itemMasterId, itsMasters),
      ),
      items: [
        ...tracked.flatMap((row) => row.currentItemId ?? []),
        ...changed.flatMap((row) => row.baseItemId ?? []),
        ...[...onMain, ...nested].map((row) => row.id),
      ],
      revising: changed.flatMap((row) =>
        row.changeType === 'modified' ? (row.currentItemId ?? []) : [],
      ),
      branches: [branch.id, mainBranchId],
    })
    return changed
  }

  /**
   * The same first step for a pass over the affected items, which it writes on
   * main one after the other. Refuses when a branch the pass takes for
   * unchanged has got a change since: the pass would release main's row and
   * leave the change behind. Releasing once more merges it.
   */
  private static async holdAffectedItems(
    changeOrderId: string,
    affectedItems: ReadonlyArray<{ affectedItemId?: string | null }>,
    tx: TransactionClient,
  ): Promise<void> {
    const pinnedIds = affectedItems.flatMap((row) => row.affectedItemId ?? [])
    const pinned = await tx
      .select({ masterId: items.masterId, designId: items.designId })
      .from(items)
      .where(inArray(items.id, pinnedIds))
    const masterIds = pinned.map((row) => row.masterId)
    const current = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(inArray(items.masterId, masterIds), eq(items.isCurrent, true)))
    const mains = await tx
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(
          eq(branches.branchType, BRANCH_TYPES.main),
          inArray(
            branches.designId,
            pinned.flatMap((row) => row.designId ?? []),
          ),
        ),
      )
    const unmerged = await tx
      .select({ id: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(
        and(
          eq(changeOrderDesigns.changeOrderId, changeOrderId),
          or(
            isNull(changeOrderDesigns.mergeStatus),
            ne(changeOrderDesigns.mergeStatus, 'merged'),
          ),
        ),
      )
    const unmergedIds = unmerged.flatMap((row) => row.id ?? [])
    const branchIds = [...mains.map((row) => row.id), ...unmergedIds]
    const itemIds = [...pinnedIds, ...current.map((row) => row.id)]

    await holdInOrder(tx, {
      tracking: and(
        inArray(branchItems.branchId, branchIds),
        inArray(branchItems.itemMasterId, masterIds),
      ),
      items: itemIds,
      revising: itemIds,
      branches: branchIds,
    })
    if (await this.changesOn(unmergedIds, tx)) {
      throw new ConflictError(
        'An item was changed on this change order while it was being released. Release it again.',
        { changeOrderId },
      )
    }
  }

  /**
   * Phase 2 — release the affected items directly, with no branch involved.
   *
   * Runs only when no branch merged: either the change order never had one, or
   * every branch it had turned out to hold no changes. Both cases leave the
   * affected-items list as the only record of what the change order does.
   * Each item goes through `applyChangeAction`; this pass adds what a release
   * with no merge commit still owes the design: a release commit on main per
   * design, and the change order's branches archived.
   */
  private static async applyAffectedItems(
    changeOrderId: string,
    userId: string,
    label: string,
    ecoDesigns: Array<ChangeOrderDesignRecord>,
    results: ChangeOrderMergeResult,
  ): Promise<void> {
    const affectedItems =
      await ChangeOrderService.getAffectedItems(changeOrderId)

    if (affectedItems.length === 0) {
      throw new ValidationError(
        'No affected items or designs associated with this change order',
      )
    }

    // Genuinely atomic: every nested service call below takes `tx` and runs
    // inside it, so a failure part-way rolls the whole pass back rather than
    // leaving the earlier items released. (It previously opened this
    // transaction and then called services on the global `db` handle, which
    // start their own — the outer transaction covered only the statements
    // written directly against `tx`.)
    //
    // SERIALIZABLE with the same retry as the branch merge, and for the same
    // reason. Every action is a check-then-act — read the item's state and
    // revision, decide from them, write both back — and at READ COMMITTED two
    // change orders listing the same master each read the pre-release row
    // and each act on it: the same revision letter minted twice, or a
    // transition stamped onto a version the other has already superseded. A
    // change order cannot race *itself* — the workflow claim CAS serializes
    // repeat transitions of one instance — so the exposure is distinct change
    // orders sharing a master, exactly what the branch path was hardened
    // against, on items indistinguishable from the outside.
    const assignedRevisions = await withSerializableRetry(
      () => {
        // Every accumulator lives inside this closure, declared fresh per
        // attempt, exactly as the branch merge declares its own. A 40001
        // rolls the transaction back and re-runs the closure — a counter or
        // a released-items map declared outside it would carry the aborted
        // attempt's entries into the retry, reporting a revision assigned
        // once as assigned twice and naming rolled-back item ids in the
        // release commit.
        let assignedThisAttempt = 0

        // Track released items by design for creating release commits
        const releasedItemsByDesign = new Map<string, ReleasedItemsForDesign>()

        return db.transaction(
          async (tx) => {
            await this.holdAffectedItems(changeOrderId, affectedItems, tx)

            for (const affected of affectedItems) {
              if (!affected.affectedItemId) continue

              const action = affected.changeAction
              if (!isKnownChangeAction(action)) {
                serviceLogger.warn(
                  { changeOrderId, action },
                  'Skipping affected item with a change action this build no longer knows',
                )
                continue
              }

              const item = await ItemService.findById(
                affected.affectedItemId,
                tx,
              )
              if (!item) continue

              const outcome = await this.applyChangeAction(
                action,
                item,
                await LifecycleService.resolveActionStates(item.itemType),
                {
                  userId,
                  tx,
                  changeOrderId,
                  initialRevisionOverride: affected.initialRevisionOverride,
                },
              )
              if (outcome.kind === 'invalid') {
                throw new ValidationError(
                  `Cannot apply "${action}" to ${item.itemNumber}: ${outcome.error}`,
                )
              }
              if (outcome.kind === 'noop') continue

              if (outcome.assignedRevision) assignedThisAttempt++
              trackReleasedItem(
                releasedItemsByDesign,
                item.designId,
                releasedEntry(item, outcome, action),
              )
            }

            // The release commit and summary for each design this pass
            // released on — shared with the post-merge pass, so the two
            // cannot drift apart again
            await this.recordDesignReleases(
              tx,
              { changeOrderId, userId, label },
              releasedItemsByDesign,
            )

            // Archive any ECO branches associated with this change order
            for (const changeOrderDesign of ecoDesigns) {
              if (changeOrderDesign.branchId) {
                await this.publishFilesOfItemsEditedInPlace(
                  changeOrderDesign.branchId,
                  tx,
                )
                // Asked before the pass began, of what main held then: another
                // release can have come in between. Archiving removes them.
                this.assertNoFileLeftBehind(
                  await filesOnSharedRows(changeOrderDesign.branchId, tx),
                )
                await BranchService.archiveBranch(
                  changeOrderDesign.branchId,
                  tx,
                  userId,
                )
              }
            }

            // In the same transaction as the work it vouches for
            await this.markImplemented(changeOrderId, tx)

            return assignedThisAttempt
          },
          { isolationLevel: 'serializable' },
        )
      },
      RELEASE_RETRIES,
      // The three signals the branch merge retries on, for the same reasons.
      // 40001 (serialization_failure) is SSI reporting that two releases read
      // and wrote overlapping rows; 40P01 (deadlock) is the same contention
      // arriving through the lock manager instead; and 23505 (unique
      // violation) is what a concurrent release looks like when it commits
      // between our snapshot and our write — the items identity index checks
      // committed data our snapshot cannot see, so it fires before SSI gets
      // the chance. A fresh attempt re-reads every affected item inside the
      // new snapshot, so an action the other release already performed is
      // skipped as idempotent (already in its target state) and a revision
      // re-resolves against what main now holds. A collision that is a
      // genuine data defect recurs identically and still surfaces once
      // retries exhaust, and anything else — a ValidationError from
      // `canApplyAction`, a NotFoundError — is rethrown untouched on the
      // first attempt.
      ['40001', '40P01', '23505'],
      RELEASE_PAUSE_MS,
    )

    results.totalRevisionsAssigned += assignedRevisions
  }

  /**
   * The release commit on main and the `design.released` summary for each
   * design a release pass acted on, inside that pass's transaction.
   *
   * Shared by both affected-item passes so they cannot drift apart, which is
   * how the post-merge pass came to release items with no summary at all.
   * Every consumer keyed on `design.released` — the superseded watermark, the
   * work-instruction alert, the ERP sync, the audit anchor — silently missed
   * what that pass released: a design in a multi-design change order whose
   * branch was skipped got no summary, and a design whose branch merged got one
   * that left those items out.
   *
   * A design whose branch also merged therefore receives a **second** summary
   * from here, carrying only what this pass released, with a null `branchId`
   * and a release commit of its own — exactly as a branchless release reads.
   */
  private static async recordDesignReleases(
    tx: TransactionClient,
    release: { changeOrderId: string; userId: string; label: string },
    releasedItemsByDesign: ReadonlyMap<string, ReleasedItemsForDesign>,
  ): Promise<void> {
    const { changeOrderId, userId, label } = release
    for (const [designId, designData] of releasedItemsByDesign) {
      if (designData.items.length === 0) continue

      const mainBranch = await BranchService.getMainBranch(designId, tx)
      if (!mainBranch) continue

      // Build revision assignments map
      const revisionsAssigned: Record<string, string> = {}
      for (const item of designData.items) {
        if (item.newRevision && item.itemNumber) {
          revisionsAssigned[item.itemNumber] = item.newRevision
        }
      }

      // The release commit, so the release appears in the design's history
      // graph
      const releaseCommit = await CommitService.create(
        {
          branchId: mainBranch.id,
          message: `Released via ${label}`,
          changeOrderItemId: changeOrderId,
          revisionsAssigned,
          itemChanges: designData.items.map((item) => ({
            itemId: item.itemId,
            changeType: item.changeType,
          })),
        },
        userId,
        tx,
      )

      // The design's summary. Its per-item facts are already on the log —
      // `applyChangeAction` emitted each as it applied it — so a consumer sees
      // the same shape and order here as on the branch-merge arm.
      await publishDomainEvent(tx, DESIGN_RELEASED, {
        actorId: userId,
        subject: { id: designId },
        context: { designId },
        correlationId: changeOrderId,
        payload: {
          changeOrderId,
          changeOrderLabel: label,
          designId,
          branchId: null,
          targetBranchId: mainBranch.id,
          mergeCommitId: releaseCommit.id,
          revisionsAssigned,
          items: designData.items.map((released) => ({
            itemId: released.itemId,
            previousItemId: released.previousItemId,
            masterId: released.masterId,
            itemNumber: released.itemNumber ?? '',
            name: released.name,
            itemType: released.itemType,
            previousRevision: released.previousRevision,
            newRevision: released.newRevision ?? released.previousRevision,
            changeType: released.changeType,
            action: released.action,
          })),
        },
      })
    }
  }

  /**
   * Phase 3 — the affected-item actions the branch merge did not carry out.
   *
   * Runs only after a branch merged, and is not a fallback: a branch merge
   * releases branch *content*, creating the new version for every item the
   * branch changed. That covers 'revise' for items that actually have a working
   * copy on a merged branch, and nothing else. State-only actions ('release',
   * 'obsolete', 'promote') take the version that already exists and only change
   * its state — a branch merge neither performs those nor conflicts with them.
   * An item added to the change order as 'revise' but never checked out has no
   * branch content either.
   *
   * Gating this pass on an action allow-list silently dropped 'promote'
   * entirely, so an ECO that both edited a BOM on its branch and promoted a part
   * completed "successfully" having never promoted it. The rule is structural
   * instead: whatever the branch merge did not handle, this does — through the
   * same `applyChangeAction` as the branchless pass, so the two cannot drift.
   *
   * It owes each design it acts on what that pass owes: a release commit and a
   * `design.released` summary (`recordDesignReleases`). A design whose branch
   * also merged gets a second summary here, for what this pass released.
   */
  private static async applyRemainingActions(
    changeOrderId: string,
    userId: string,
    label: string,
    designsWithBranches: Array<ChangeOrderDesignRecord>,
    results: ChangeOrderMergeResult,
  ): Promise<void> {
    const affectedItems =
      await ChangeOrderService.getAffectedItems(changeOrderId)

    // Masters whose content a merged branch already released
    const mergedBranchIds = designsWithBranches
      .filter((d) => d.branchId)
      .map((d) => d.branchId!)
    const handledMasterIds = new Set(
      mergedBranchIds.length > 0
        ? (
            await db
              .select({ itemMasterId: branchItems.itemMasterId })
              .from(branchItems)
              .where(
                and(
                  inArray(branchItems.branchId, mergedBranchIds),
                  isNotNull(branchItems.changeType),
                ),
              )
          ).map((r) => r.itemMasterId)
        : [],
    )

    // One transaction for the whole pass: it previously ran bare, so an
    // action that failed half way through left the ones before it applied
    // with no record that the pass was incomplete.
    //
    // SERIALIZABLE and retried, symmetric with the branch merge and with
    // applyAffectedItems: the same check-then-act shape, on items another
    // change order may be releasing at this very moment.
    const assignedRevisions = await withSerializableRetry(
      () => {
        // Per-attempt, for the reason spelled out in applyAffectedItems: the
        // retry re-runs this closure from the top, so a counter declared
        // outside it would add the aborted attempt's revisions to the
        // successful one's. `handledMasterIds` stays outside deliberately —
        // it records what the branch merge already committed, which no retry
        // of this pass can change.
        let assignedThisAttempt = 0
        // Per-attempt too: a map declared outside the closure would carry an
        // aborted attempt's items into the summary of the one that commits.
        const releasedItemsByDesign = new Map<string, ReleasedItemsForDesign>()

        return db.transaction(
          async (tx) => {
            await this.holdAffectedItems(
              changeOrderId,
              affectedItems.filter(
                (row) =>
                  !row.affectedItemMasterId ||
                  !handledMasterIds.has(row.affectedItemMasterId),
              ),
              tx,
            )

            for (const affected of affectedItems) {
              if (!affected.affectedItemId) continue

              const action = affected.changeAction
              if (!isKnownChangeAction(action)) {
                serviceLogger.warn(
                  { changeOrderId, action },
                  'Skipping affected item with a change action this build no longer knows',
                )
                continue
              }

              // The branch merge owns items it actually released
              if (
                affected.affectedItemMasterId &&
                handledMasterIds.has(affected.affectedItemMasterId)
              ) {
                continue
              }

              const item = await ItemService.findById(
                affected.affectedItemId,
                tx,
              )
              if (!item) continue

              const outcome = await this.applyChangeAction(
                action,
                item,
                await LifecycleService.resolveActionStates(item.itemType),
                {
                  userId,
                  tx,
                  changeOrderId,
                  initialRevisionOverride: affected.initialRevisionOverride,
                },
              )
              if (outcome.kind === 'invalid') {
                throw new ValidationError(
                  `Cannot apply "${action}" to ${item.itemNumber}: ${outcome.error}`,
                )
              }
              if (outcome.kind !== 'applied') continue
              if (outcome.assignedRevision) assignedThisAttempt++
              trackReleasedItem(
                releasedItemsByDesign,
                item.designId,
                releasedEntry(item, outcome, action),
              )
            }

            // The summary every release arm owes its designs; see
            // `recordDesignReleases` for what its absence here cost
            await this.recordDesignReleases(
              tx,
              { changeOrderId, userId, label },
              releasedItemsByDesign,
            )

            // Every row this change order releases has its files by now
            for (const { branchId } of designsWithBranches) {
              if (!branchId) continue
              await this.publishFilesOfItemsEditedInPlace(branchId, tx)
              await removeSupersededFiles(branchId, userId, tx)
            }

            // In the same transaction as the work it vouches for
            await this.markImplemented(changeOrderId, tx)

            return assignedThisAttempt
          },
          { isolationLevel: 'serializable' },
        )
      },
      RELEASE_RETRIES,
      // The same three codes as applyAffectedItems, retried for the same
      // reasons: 40001 and 40P01 are two faces of the same contention, and
      // 23505 is a concurrent release committing between our snapshot and
      // our write. A fresh attempt re-reads each item's state, so an action
      // the other release already applied is skipped rather than repeated.
      ['40001', '40P01', '23505'],
      RELEASE_PAUSE_MS,
    )

    results.totalRevisionsAssigned += assignedRevisions
  }

  /**
   * Record that this change order's affected-item pass committed:
   * `change_orders.implemented_at`, written inside that pass's transaction so
   * it is exactly as true as the revisions it vouches for. `merge()` reads it
   * to skip a retry; nothing else writes it. First completion wins.
   */
  private static async markImplemented(
    changeOrderId: string,
    tx: TransactionClient,
  ): Promise<void> {
    await tx
      .update(changeOrders)
      .set({ implementedAt: new Date() })
      .where(
        and(
          eq(changeOrders.itemId, changeOrderId),
          isNull(changeOrders.implementedAt),
        ),
      )
  }

  /**
   * Phase 4 — stamp a baseline tag on every affected design.
   *
   * A tag that fails to create must not fail the release it describes: the
   * merge has already committed, and a duplicate baseline name is the common
   * cause.
   */
  private static async createBaselineTags(
    changeOrderId: string,
    userId: string,
    changeOrderNumber: string,
    changeOrderData: ChangeOrder,
  ): Promise<void> {
    if (!changeOrderData.isBaseline || !changeOrderData.baselineName) return

    const baselineName = changeOrderData.baselineName
    const changeOrderDesignsForTags =
      await ChangeOrderService.getChangeOrderDesigns(changeOrderId)

    for (const changeOrderDesign of changeOrderDesignsForTags) {
      try {
        await DesignService.createTag(
          changeOrderDesign.designId,
          {
            name: baselineName,
            description: `Baseline created by the release of ${releaseLabel({
              itemNumber: changeOrderNumber,
              changeType: changeOrderData.changeType,
            })}`,
            tagType: TAG_TYPES.changeOrderRelease,
          },
          userId,
        )
      } catch (error) {
        // Log but don't fail the release if tag creation fails (e.g., duplicate name)
        serviceLogger.warn(
          { err: error, baselineName, designId: changeOrderDesign.designId },
          'Failed to create baseline tag',
        )
      }
    }
  }

  /**
   * Release a change order - merges all branches to main OR implements affected items
   * Supports two workflows:
   * 1. ECO-as-branch: Merge ECO branches to main with revision assignment
   * 2. Simple affected items: Directly implement the affected items
   *
   * Called via ChangeOrderService.close() from INSIDE the releasing workflow
   * transition, in its `beforeFinalize` hook — after guards, approvals and
   * before-actions have passed, but before any state write. The transition
   * only completes if this succeeds; a failure here leaves the change order
   * in its pre-final state and immediately retryable (see
   * ChangeOrderService.executeWorkflowTransition).
   */
  static async merge(
    changeOrderId: string,
    userId: string,
  ): Promise<ChangeOrderMergeResult> {
    // Get the change order
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change order', changeOrderId)
    }
    // Note: No state validation here — state is the workflow's to manage.
    // This runs inside the transition's beforeFinalize hook, so the final
    // state is written only after this method has succeeded.

    // A release whose work already ran to completion is not run again. The
    // affected-item pass stamps `implementedAt` inside its final transaction
    // (`markImplemented`), so it is set exactly when the revisions it vouches
    // for are committed. This is the retry after the transition's own state
    // write failed: the branches are merged and archived, the letters are
    // assigned, and a second pass would mint a branchless `revise` its next
    // letter on top of the one the first pass created. `cancel()` never sets
    // it, so a cancel that failed the same way cannot be mistaken for this.
    const implementedAt = await db
      .select({ implementedAt: changeOrders.implementedAt })
      .from(changeOrders)
      .where(eq(changeOrders.itemId, changeOrderId))
      .then((rows) => rows.at(0)?.implementedAt ?? null)
    if (implementedAt) {
      // The baseline tag is the one step outside that transaction. Creating
      // it is idempotent (a duplicate name is logged and skipped), so a retry
      // still gets one if the first attempt died between the pass and the tag.
      await this.createBaselineTags(
        changeOrderId,
        userId,
        changeOrder.itemNumber,
        changeOrder as unknown as ChangeOrder,
      )
      return {
        changeOrder: changeOrder as unknown as typeof items.$inferSelect,
        designs: [],
        totalRevisionsAssigned: 0,
      }
    }

    // Drivers allow-list (WI-4.4): the ECO's Driving lifecycle must be
    // authorized by every Driven lifecycle it is about to act on. Checked
    // once up front so no merge path (branch or affected-items) can act
    // unauthorized. Without a workflow instance there is no Driving
    // lifecycle acting, so there is nothing to gate.
    await this.assertDriverAuthorized(changeOrderId)

    // What is about to release must be what was reviewed
    await this.assertScopeMatchesBranchContent(changeOrderId)

    const results: ChangeOrderMergeResult = {
      changeOrder: changeOrder as unknown as typeof items.$inferSelect,
      designs: [],
      totalRevisionsAssigned: 0,
    }

    // Every design this change order touches, and the subset with branches
    const ecoDesigns =
      await ChangeOrderService.getChangeOrderDesigns(changeOrderId)
    const designsWithBranches = ecoDesigns.filter((d) => d.branchId)

    // Before the first design merges, for all of them: each merge commits on
    // its own, so one refused later would leave the earlier ones released
    await assertBranchHoldsOwnItems(
      designsWithBranches.flatMap((d) =>
        d.branchId && d.mergeStatus !== 'merged' ? [d.branchId] : [],
      ),
    )
    await assertLinesLeadToMain(changeOrderId)
    await this.assertListsNothingForeign(changeOrderId)
    this.assertNoFileLeftBehind(
      await this.filesLeftBehind(changeOrderId, designsWithBranches),
    )
    // The last of the checks is made: from here on the branches are written
    for (const { branchId, designId, mergeStatus } of designsWithBranches) {
      if (branchId && mergeStatus !== 'merged') {
        await withdrawUnneededCopies({ branchId, designId }, userId)
      }
    }

    // Every row this release will move: the branches' working copies and
    // the affected items, read before the merge re-homes their edges and
    // mints the released rows. A cached thread of any of them is wrong the
    // moment the release commits, and the mutators that normally keep the
    // cache honest are not on this path.
    const touchedItemIds = await this.rowsTouchedBy(
      changeOrderId,
      designsWithBranches,
    )

    const branchesMerged = await this.mergeBranches(
      changeOrderId,
      userId,
      designsWithBranches,
      results,
    ).catch(async (error: unknown) => {
      throw await withWhatIsReleased(error, changeOrderId)
    })

    if (branchesMerged === 0) {
      await this.applyAffectedItems(
        changeOrderId,
        userId,
        releaseLabel(changeOrder),
        ecoDesigns,
        results,
      )
    } else {
      await this.applyRemainingActions(
        changeOrderId,
        userId,
        releaseLabel(changeOrder),
        designsWithBranches,
        results,
      )
    }

    // The workflow, not this method, moves the change order to its final
    // state — the transition whose beforeFinalize hook invoked us (through
    // ChangeOrderService.close()) writes it once this returns successfully.

    await this.createBaselineTags(
      changeOrderId,
      userId,
      changeOrder.itemNumber,
      changeOrder as unknown as ChangeOrder,
    )

    // Return the updated change order
    results.changeOrder = (await ItemService.findById(
      changeOrderId,
    ))! as unknown as typeof items.$inferSelect

    await ThreadCacheService.invalidateForItemsQuietly(touchedItemIds)

    return results
  }

  /**
   * Refuse to release what another change order or a workspace has not
   * finished. Nothing lists such an item any more; a list written by an
   * earlier version still can.
   */
  private static async assertListsNothingForeign(
    changeOrderId: string,
  ): Promise<void> {
    const foreign = await findForeignDraftsListed(changeOrderId)
    if (foreign.length === 0) return
    throw new ValidationError(
      `Cannot release: ${foreign.map(listedForeignDraftReason).join(' ')}`,
    )
  }

  /**
   * What this change order attached to rows of main that its release leaves as
   * they are.
   *
   * A change order from before a branch edited a row of its own can hold a file
   * on main's draft, and its release publishes that file with the draft. Where
   * another change order has released the draft since, there is nothing left to
   * publish it with, and it would be gone without a word.
   */
  private static async filesLeftBehind(
    changeOrderId: string,
    designsWithBranches: Array<ChangeOrderDesignRecord>,
  ): Promise<Array<FileOnSharedRow>> {
    const attached: Array<FileOnSharedRow> = []
    for (const { branchId, mergeStatus } of designsWithBranches) {
      if (!branchId || mergeStatus === 'merged') continue
      attached.push(...(await filesOnSharedRows(branchId)))
    }
    if (attached.length === 0) return []

    const listed = new Map(
      (await ChangeOrderService.getAffectedItems(changeOrderId)).map((row) => [
        row.affectedItemMasterId,
        row,
      ]),
    )
    const releasedInPlace = new Set<string>()
    for (const masterId of new Set(attached.map(({ item }) => item.masterId))) {
      const affected = listed.get(masterId)
      if (!affected?.affectedItemDetails) continue
      const { affectedItemDetails: item, changeAction: action } = affected
      if (action !== 'release' && action !== 'promote') continue
      const outcome = await this.applyChangeAction(
        action,
        item,
        await LifecycleService.resolveActionStates(item.itemType),
        {
          dryRun: true,
          initialRevisionOverride: affected.initialRevisionOverride,
        },
      )
      if (outcome.kind === 'applied') releasedInPlace.add(outcome.itemId)
    }
    return attached.filter(({ item }) => !releasedInPlace.has(item.id))
  }

  /** Refuse a release that would lose such a file, before it writes anything. */
  private static assertNoFileLeftBehind(files: Array<FileOnSharedRow>): void {
    const left = describeFilesLeftBehind(files)
    if (left.length === 0) return
    const named = left.slice(0, 10).map(({ message }) => message)
    throw new ValidationError(
      `Cannot release: ${named.join('. ')}${left.length > named.length ? `. And ${left.length - named.length} more` : ''}`,
      undefined,
      { operation: 'merge', resource: 'ChangeOrder' },
    )
  }

  /**
   * The item rows a release of `changeOrderId` will re-home or supersede:
   * the affected items and every row its branches hold. Expanded to whole
   * lineages by the cache itself, so the released rows minted later are
   * covered too.
   */
  private static async rowsTouchedBy(
    changeOrderId: string,
    designsWithBranches: Array<{ branchId: string | null }>,
  ): Promise<Array<string>> {
    const ids = new Set<string>()
    for (const affected of await ChangeOrderService.getAffectedItems(
      changeOrderId,
    )) {
      if (affected.affectedItemId) ids.add(affected.affectedItemId)
    }
    const branchIds = designsWithBranches
      .map((d) => d.branchId)
      .filter((id): id is string => id !== null)
    if (branchIds.length > 0) {
      const rows = await db
        .select({ currentItemId: branchItems.currentItemId })
        .from(branchItems)
        .where(inArray(branchItems.branchId, branchIds))
      for (const row of rows) {
        if (row.currentItemId) ids.add(row.currentItemId)
      }
    }
    return [...ids]
  }

  /**
   * Add to `states` those of every item type the branch tracks that is not in
   * it yet. Asked again inside the release's transaction, for the type of an
   * item somebody added since.
   */
  private static async resolveStatesOn(
    branchId: string,
    states: Map<string, ResolvedActionStates>,
    client: TransactionClient | typeof db,
  ): Promise<void> {
    const onBranch = await client
      .selectDistinct({ itemType: items.itemType })
      .from(branchItems)
      .innerJoin(items, eq(items.id, branchItems.currentItemId))
      .where(eq(branchItems.branchId, branchId))
    for (const { itemType } of onBranch) {
      if (states.has(itemType)) continue
      states.set(itemType, await LifecycleService.resolveActionStates(itemType))
    }
  }

  /**
   * Merge a single ECO branch to main branch
   * Handles revision letter assignment
   */
  static async mergeBranchToMain(
    branchId: string,
    changeOrderId: string,
    userId: string,
  ): Promise<MergeResult> {
    // 1. Get branch and validate it's an ECO branch
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId)
    }
    if (branch.branchType !== BRANCH_TYPES.changeOrder) {
      throw new ValidationError(
        'Only change-order branches can be merged to main',
      )
    }
    // For the text this merge leaves behind
    const changeOrder = await ItemService.findById(changeOrderId)
    const label = changeOrder ? releaseLabel(changeOrder) : changeOrderId

    // 2. Get main branch for design
    const mainBranch = await BranchService.getMainBranch(branch.designId)
    if (!mainBranch) {
      throw new NotFoundError('Main branch', branch.designId)
    }

    // The affected-items row is the approved source of an imported initial
    // revision. Resolve it by master because the branch carries a different
    // item-version id from the row originally added to the ECO.
    const initialRevisionOverrides = new Map(
      (
        await db
          .select({
            masterId: changeOrderAffectedItems.affectedItemMasterId,
            revision: changeOrderAffectedItems.initialRevisionOverride,
          })
          .from(changeOrderAffectedItems)
          .where(
            and(
              eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
              eq(changeOrderAffectedItems.changeAction, 'release'),
              isNotNull(changeOrderAffectedItems.affectedItemMasterId),
              isNotNull(changeOrderAffectedItems.initialRevisionOverride),
            ),
          )
      ).map((row) => [row.masterId!, row.revision!]),
    )

    // 4. Resolve the lifecycle states each item type releases into, before
    // opening the transaction. `resolveActionStates` is the one place those
    // five values and their fallbacks are worked out; the registry memoizes the
    // underlying definition, so asking per type costs one read each.
    const lifecycleStateCache = new Map<string, ResolvedActionStates>()
    await this.resolveStatesOn(branchId, lifecycleStateCache, db)

    // 5. The whole release of this design, as one serializable transaction:
    // item versions, BOM structure, cross-design references, the merge commit,
    // file promotion, branch archival, and the change order's record of it. It
    // used to stop after the item loop, so a failure creating the merge commit
    // left items released on main with no commit recording it and the design
    // still marked pending.
    const released = await withSerializableRetry(
      () => {
        // Every accumulator lives inside this closure, declared fresh per
        // attempt. A serialization failure (40001) rolls the transaction back
        // and re-runs the closure — accumulators declared outside it would
        // carry the aborted attempt's entries into the retry, double-counting
        // revisions and handing the post-commit dispatches (watermarks, WI
        // alerts, MBOM notifications) phantom item ids from rows that were
        // never committed.
        const revisionsAssigned: Record<string, string> = {}
        let itemsMerged = 0
        let itemsAdded = 0
        let itemsDeleted = 0
        const itemChanges: Array<{
          itemId: string
          itemMasterId: string
          changeType: 'added' | 'modified' | 'deleted'
          previousItemId?: string
        }> = []

        // Track mapping of old item IDs to new released item IDs for BOM relationship updates
        // Key: baseItemId (old revision), Value: releasedItemId (new revision)
        const itemIdMapping = new Map<string, string>()
        // Also track masterId -> new item ID for resolving children that may only have masterId
        const masterIdToNewItemId = new Map<string, string>()

        // Produced inside the transaction, consumed after it commits
        const upstreamItems: Array<UpstreamChangeItem> = []

        return db.transaction(
          async (tx) => {
            const changedItems = await this.holdBranchRelease(
              branch,
              mainBranch.id,
              tx,
            )
            if (changedItems.length === 0) {
              throw new ValidationError('No changes to merge')
            }
            await this.assertScopeMatchesBranchContent(changeOrderId, tx)
            await this.resolveStatesOn(branchId, lifecycleStateCache, tx)

            // A release moves the rows of one design onto that design's main,
            // so a row of any other design stops it
            await assertBranchHoldsOwnItems([branchId], {}, tx)

            // An item main has got meanwhile, from another change order that
            // needed it too, is used and not added a second time. First, so
            // that everything below finds the lines naming main's.
            const replaced = await useMainsOnRelease(branch, userId, tx)
            const releasing = changedItems.filter(
              (bi) => !replaced.has(bi.itemMasterId),
            )
            // Another release can have deleted a child since it was asked first
            await assertLinesLeadToMain(changeOrderId, tx)

            // Re-check for concurrent modifications inside the transaction,
            // against its own snapshot. validateMerge ran the same check
            // earlier, but outside the transaction its answer can go stale:
            // another change order can release this master between validation
            // and here — including before this snapshot even opens, in which
            // case there is no overlap for SERIALIZABLE to detect and the
            // stale merge would supersede the other release with old content.
            // On a retry this also re-runs against the fresh snapshot, so a
            // release that beat us during attempt one surfaces as a conflict
            // instead of being silently overwritten.
            const concurrentConflicts =
              await this.detectConcurrentModifications(
                releasing,
                mainBranch.designId,
                { tx, states: lifecycleStateCache },
              )
            if (concurrentConflicts.length > 0) {
              // Not a 40001: the retry wrapper surfaces this to the caller
              // instead of retrying, which is correct — main has genuinely
              // moved, and no number of retries makes this branch's base fresh.
              throw new MergeConflictError(
                `Cannot merge: ${concurrentConflicts.map((c) => c.reason).join(', ')}`,
                {
                  changeOrderId,
                  branchId,
                  conflicts: concurrentConflicts,
                },
              )
            }

            // What each of them replaces or retires: main's version now, and
            // not the one the branch started from. Another change order can
            // have released a newer one that says the same.
            const onMain = await mainVersions(
              branch.designId,
              releasing.map((bi) => bi.itemMasterId),
              tx,
            )

            for (const bi of releasing) {
              if (!bi.currentItemId || !bi.changeType) continue

              // Get the current item version on the ECO branch
              const currentItem = await tx
                .select()
                .from(items)
                .where(eq(items.id, bi.currentItemId))
                .limit(1)
                .then((r) => r.at(0))

              if (!currentItem) continue

              // Pre-resolved above from this exact item set, so a miss means the
              // item's type changed under us — an invariant break, not something
              // to paper over with hardcoded state names.
              const lifecycleStates = lifecycleStateCache.get(
                currentItem.itemType,
              )
              if (!lifecycleStates) {
                throw new InternalError(
                  `No lifecycle states resolved for item type "${currentItem.itemType}" on branch ${branchId}`,
                  undefined,
                  { operation: 'mergeBranchToMain' },
                )
              }

              if (bi.changeType === 'added') {
                // New item - assign its first revision
                const newRevision = await this.firstRevision(
                  currentItem,
                  lifecycleStates.revisionScheme,
                  initialRevisionOverrides.get(bi.itemMasterId),
                  tx,
                )

                // Create new item version with assigned revision
                const releasedItem = takeFirst(
                  await tx
                    .insert(items)
                    .values({
                      ...currentItem,
                      id: undefined,
                      revision: newRevision,
                      // Free lifecycles define no release action: their items
                      // merge without a lifecycle stamp and keep their state
                      state: lifecycleStates.releaseState ?? currentItem.state,
                      isCurrent: true,
                      modifiedAt: new Date(),
                      modifiedBy: userId,
                    } as typeof items.$inferInsert)
                    .returning(),
                )

                await copyTypeSpecificData(
                  currentItem.itemType,
                  currentItem.id,
                  releasedItem.id,
                  tx,
                )

                // Files belong to an item version, and this release minted a new
                // row - without carrying them the part's CAD and attachments are
                // invisible on main, because listings resolve the item to the
                // released row and look files up by it. Released, so branchless.
                // Every file on the row is this branch's: the item was created
                // here, and nothing else can check it out before it is released.
                await FileService.copyFilesToItem({
                  sourceItemId: currentItem.id,
                  targetItemId: releasedItem.id,
                  visibleOn: 'every-branch',
                  branchId: null,
                  tx,
                })

                // Mark old item as not current
                await tx
                  .update(items)
                  .set({ isCurrent: false })
                  .where(eq(items.id, currentItem.id))

                // Update or create main branch branchItem
                const mainBranchItem = await tx
                  .select()
                  .from(branchItems)
                  .where(
                    and(
                      eq(branchItems.branchId, mainBranch.id),
                      eq(branchItems.itemMasterId, bi.itemMasterId),
                    ),
                  )
                  .limit(1)
                  .then((r) => r.at(0))

                if (mainBranchItem) {
                  await tx
                    .update(branchItems)
                    .set({ currentItemId: releasedItem.id })
                    .where(eq(branchItems.id, mainBranchItem.id))
                } else {
                  await tx.insert(branchItems).values({
                    branchId: mainBranch.id,
                    itemMasterId: bi.itemMasterId,
                    currentItemId: releasedItem.id,
                    baseItemId: releasedItem.id,
                    changeType: null,
                  })
                }

                // Track mapping for BOM relationship updates
                // For added items, map from the draft item to the released item
                itemIdMapping.set(currentItem.id, releasedItem.id)
                masterIdToNewItemId.set(bi.itemMasterId, releasedItem.id)

                revisionsAssigned[currentItem.itemNumber] = newRevision
                itemsAdded++
                itemChanges.push({
                  itemId: releasedItem.id,
                  itemMasterId: bi.itemMasterId,
                  changeType: 'added',
                })
              } else if (bi.changeType === 'modified') {
                // Check if currentItem is already a working copy (unreleased
                // revision marker). If so, release it directly instead of
                // creating another revision. The predicate is shared with the
                // writers so a copy stamped 'DRAFT' by saveChanges/rebase is
                // not mistaken for a released revision.
                const isWorkingCopy = RevisionService.isWorkingRevision(
                  currentItem.revision,
                )

                let releasedItemId: string
                let finalRevision: string

                if (isWorkingCopy) {
                  // Working copy exists - transition it to Released.
                  // The revision comes from main's CURRENT item, not the base
                  // item, since another ECO may have released a newer revision
                  // since this branch was cut. `previewMerge` calls the same
                  // helper, so what it predicts is what this assigns.
                  const resolved = await this.resolveModifiedRevision(
                    currentItem,
                    mainBranch.id,
                    lifecycleStates.revisionScheme,
                    initialRevisionOverrides.get(bi.itemMasterId),
                    tx,
                  )
                  finalRevision = resolved.newRevision
                  // A first release goes where releasing the item goes, and a
                  // later one where revising it does
                  const releasedState = resolved.isFirstRelease
                    ? (lifecycleStates.releaseState ??
                      lifecycleStates.reviseState)
                    : lifecycleStates.reviseState

                  // Update working copy with final revision and released state
                  await tx
                    .update(items)
                    .set({
                      revision: finalRevision,
                      state: releasedState ?? currentItem.state,
                      isCurrent: true,
                      modifiedAt: new Date(),
                      modifiedBy: userId,
                    })
                    .where(eq(items.id, currentItem.id))

                  // Working copy promoted in place: drop any uncommitted draft -
                  // only the committed manifest is what the release means
                  if (currentItem.itemType === 'Software') {
                    await tx
                      .update(software)
                      .set({ draftManifestId: null })
                      .where(eq(software.itemId, currentItem.id))
                  }

                  releasedItemId = currentItem.id
                } else {
                  // No working copy - create new revision (legacy fallback)
                  const newRevision = RevisionService.getNextRevision(
                    currentItem.revision,
                    lifecycleStates.revisionScheme,
                  )
                  const releasedItem = takeFirst(
                    await tx
                      .insert(items)
                      .values({
                        ...currentItem,
                        id: undefined,
                        revision: newRevision,
                        state: lifecycleStates.reviseState ?? currentItem.state,
                        isCurrent: true,
                        modifiedAt: new Date(),
                        modifiedBy: userId,
                      } as typeof items.$inferInsert)
                      .returning(),
                  )

                  await copyTypeSpecificData(
                    currentItem.itemType,
                    currentItem.id,
                    releasedItem.id,
                    tx,
                  )

                  // Same new-row problem as the added path: a revision created
                  // here would otherwise be released with no files at all. The
                  // row may be main's own, so only this branch's files ship.
                  await FileService.copyFilesToItem({
                    sourceItemId: currentItem.id,
                    targetItemId: releasedItem.id,
                    visibleOn: { branchId },
                    branchId: null,
                    tx,
                  })

                  releasedItemId = releasedItem.id
                  finalRevision = newRevision
                }

                await this.supersedePriorVersions(
                  bi.itemMasterId,
                  releasedItemId,
                  lifecycleStates.supersededState,
                  tx,
                )

                // Update main branch branchItem
                const mainBranchItem = await tx
                  .select()
                  .from(branchItems)
                  .where(
                    and(
                      eq(branchItems.branchId, mainBranch.id),
                      eq(branchItems.itemMasterId, bi.itemMasterId),
                    ),
                  )
                  .limit(1)
                  .then((r) => r.at(0))

                if (mainBranchItem) {
                  await tx
                    .update(branchItems)
                    .set({ currentItemId: releasedItemId })
                    .where(eq(branchItems.id, mainBranchItem.id))
                } else {
                  await tx.insert(branchItems).values({
                    branchId: mainBranch.id,
                    itemMasterId: bi.itemMasterId,
                    currentItemId: releasedItemId,
                    baseItemId: bi.baseItemId,
                    changeType: null,
                  })
                }

                // Track mapping for BOM relationship updates
                // Map from base item (old revision) to released item (new revision)
                if (bi.baseItemId) {
                  itemIdMapping.set(bi.baseItemId, releasedItemId)
                }
                masterIdToNewItemId.set(bi.itemMasterId, releasedItemId)

                revisionsAssigned[currentItem.itemNumber] = finalRevision
                itemsMerged++
                itemChanges.push({
                  itemId: releasedItemId,
                  itemMasterId: bi.itemMasterId,
                  changeType: 'modified',
                  previousItemId:
                    onMain.get(bi.itemMasterId)?.id ??
                    bi.baseItemId ??
                    undefined,
                })
              } else if (bi.changeType === 'deleted') {
                // Deleted item - mark as obsolete on main using lifecycle config
                //
                // A 'deleted' branch row always carries a base, so there is no
                // reachable null case here and no else is written for one: the
                // sole writer of `baseItemId: null` is
                // `CheckoutService.createOnBranch`, and deleting what the
                // branch added retires that row outright — and soft-deletes
                // its working copy — rather than restamping it 'deleted'.
                //
                // Main without the item had it deleted by somebody else, and
                // then there is nothing left to retire.
                const retired = onMain.get(bi.itemMasterId)
                if (retired) {
                  await tx
                    .update(items)
                    .set({
                      // No obsolete mapping (Free lifecycles): the deleted
                      // item keeps its state and is marked deleted only
                      ...(lifecycleStates.obsoleteState
                        ? { state: lifecycleStates.obsoleteState }
                        : {}),
                      isDeleted: true,
                      deletedAt: new Date(),
                      deletedBy: userId,
                    })
                    .where(eq(items.id, retired.id))

                  // Remove from main branch tracking
                  await tx
                    .delete(branchItems)
                    .where(
                      and(
                        eq(branchItems.branchId, mainBranch.id),
                        eq(branchItems.itemMasterId, bi.itemMasterId),
                      ),
                    )
                }

                itemsDeleted++
                itemChanges.push({
                  itemId: retired?.id ?? bi.baseItemId ?? bi.currentItemId,
                  itemMasterId: bi.itemMasterId,
                  changeType: 'deleted',
                })
              }
            }

            // 5b. Copy BOM relationships for all modified/added items
            // This is done after all items are processed so we can resolve child references
            // to their new released versions when both parent and child are revised
            const nestedOnRelease = new Set<string>()
            for (const bi of releasing) {
              if (!bi.currentItemId || bi.changeType === 'deleted') continue

              // Get the released item ID for this item
              const releasedItemId = bi.baseItemId
                ? itemIdMapping.get(bi.baseItemId)
                : masterIdToNewItemId.get(bi.itemMasterId)

              if (!releasedItemId) continue

              // The branch's own version of the item is the authority on its
              // structure: every step that mints a working copy carries the
              // item's relationships onto it (copyRelationshipsToItem), and the
              // copy is what the user edits on the ECO branch (adding,
              // re-quantifying or DELETING lines). Reading from baseItemId
              // instead would resurrect every line deleted on the branch — and
              // a copy whose every line was deleted releases an intentionally
              // emptied structure, not the base's.
              const sourceItemId = bi.currentItemId

              const parentRelationships = await tx
                .select()
                .from(itemRelationships)
                .where(eq(itemRelationships.sourceId, sourceItemId))

              // Replace the released item's structure with the branch's, so a
              // line deleted on the branch does not come back.
              if (releasedItemId !== sourceItemId) {
                await tx
                  .delete(itemRelationships)
                  .where(eq(itemRelationships.sourceId, releasedItemId))
              }

              // Resolve every target's masterId in one query rather than one
              // per relationship — this loop runs inside the serializable
              // transaction, and each round trip here widens the window in
              // which a concurrent release collides with this one. A trace
              // edge's affirmation names a target row of its own, which is
              // re-pointed by the same rule as the edge's target.
              const unmappedTargetIds = [
                ...new Set(
                  parentRelationships
                    .flatMap((rel) => {
                      const affirmed = affirmationOf(rel.metadata)
                      return affirmed
                        ? [rel.targetId, affirmed.targetId]
                        : [rel.targetId]
                    })
                    .filter((id) => !itemIdMapping.has(id)),
                ),
              ]
              const targetMasterById = new Map(
                unmappedTargetIds.length > 0
                  ? (
                      await tx
                        .select({ id: items.id, masterId: items.masterId })
                        .from(items)
                        .where(inArray(items.id, unmappedTargetIds))
                    ).map((r) => [r.id, r.masterId])
                  : [],
              )

              // A target revised in this same ECO is named by its new released
              // row: a direct mapping for the row, else a mapping for its master.
              const resolveTarget = (targetId: string): string => {
                const direct = itemIdMapping.get(targetId)
                if (direct) return direct
                const targetMasterId = targetMasterById.get(targetId)
                return (
                  (targetMasterId && masterIdToNewItemId.get(targetMasterId)) ||
                  targetId
                )
              }

              // An item can list one child twice in the same place, through two
              // of its versions, and both become the same line here. The one
              // that names the newer version is the one to keep: what is being
              // released, else what that replaces, else one from before it.
              const age = ({ targetId }: (typeof parentRelationships)[0]) => {
                if (resolveTarget(targetId) === targetId) return 0
                return itemIdMapping.has(targetId) ? 1 : 2
              }
              const inPlace = new Set<string>()
              const lines: typeof parentRelationships = []
              const superfluous: typeof parentRelationships = []
              for (const rel of [...parentRelationships].sort(
                (one, other) => age(one) - age(other),
              )) {
                const key = ItemRelationshipService.edgeKey({
                  ...rel,
                  targetId: resolveTarget(rel.targetId),
                })
                // Lines that stay as they are do not collide, whatever they say
                if (age(rel) > 0 && inPlace.has(key)) superfluous.push(rel)
                else lines.push(rel)
                inPlace.add(key)
              }
              if (releasedItemId === sourceItemId) {
                await removeLines(tx, superfluous, userId)
              }

              // Copy each relationship, resolving child references to new revisions
              for (const rel of lines) {
                const resolvedTargetId = resolveTarget(rel.targetId)

                // The edge's metadata is the working copy's — a trace claim's
                // affirmation lives there, re-homed onto the released row when
                // it was made on the branch (items/trace-affirmation.ts).
                const metadata = carryAffirmation(rel.metadata, {
                  fromSourceId: sourceItemId,
                  toSourceId: releasedItemId,
                  resolveTarget,
                })

                if (rel.relationshipType === 'BOM') {
                  nestedOnRelease.add(resolvedTargetId)
                }

                if (releasedItemId === sourceItemId) {
                  // The working copy was released in place, so its rows already
                  // hang off the released item — only re-point a child that was
                  // revised in this same ECO.
                  if (
                    resolvedTargetId !== rel.targetId ||
                    metadata !== rel.metadata
                  ) {
                    await tx
                      .update(itemRelationships)
                      .set({ targetId: resolvedTargetId, metadata })
                      .where(eq(itemRelationships.id, rel.id))
                  }
                } else {
                  await tx
                    .insert(itemRelationships)
                    .values({
                      sourceId: releasedItemId,
                      targetId: resolvedTargetId,
                      relationshipType: rel.relationshipType,
                      quantity: rel.quantity,
                      findNumber: rel.findNumber,
                      referenceDesignator: rel.referenceDesignator,
                      metadata,
                      ...carriedEdgeColumns(rel),
                      option: rel.option,
                      targetMakeCode: rel.targetMakeCode,
                      createdBy: userId,
                    })
                    .onConflictDoNothing()
                }
              }
            }
            // 5b*. What named an unreleased version of these, anywhere, names
            // the one released in its place. That version is main's as this
            // release found it, or the draft a new item was made in here. Where
            // main has a revision there is nothing to follow: another change
            // order's release has moved what named the draft before it.
            const firstReleases = new Map<string, string>()
            for (const bi of releasing) {
              const releasedItemId = masterIdToNewItemId.get(bi.itemMasterId)
              if (!releasedItemId) continue
              if (bi.changeType === 'added' && bi.currentItemId) {
                firstReleases.set(bi.currentItemId, releasedItemId)
              }
              const before = onMain.get(bi.itemMasterId)
              if (
                before &&
                RevisionService.isWorkingRevision(before.revision)
              ) {
                firstReleases.set(before.id, releasedItemId)
              }
            }
            await followDrafts(tx, { successors: firstReleases, userId })

            // 5b'. A part that a released line now nests is a child of main's
            // structure, not a top-level part of it. Nesting on the branch
            // left a main row's designation alone — main had not changed —
            // so this is where it is cleared; a part revised in the same
            // change order resolved to its released row above, so that is
            // the row named here.
            if (nestedOnRelease.size > 0) {
              await tx
                .update(items)
                .set({ inDesignStructure: false })
                .where(
                  and(
                    inArray(items.id, [...nestedOnRelease]),
                    eq(items.itemType, 'Part'),
                    eq(items.designId, branch.designId),
                    eq(items.inDesignStructure, true),
                  ),
                )
            }

            // 5c. Merge cross-design references (promote added, remove deleted)
            await CrossDesignReferenceService.mergeReferencesOnRelease(
              branch.designId,
              branchId,
              tx,
            )

            // 6. Create merge commit
            const commit = await CommitService.createMergeCommit(
              {
                targetBranchId: mainBranch.id,
                sourceBranchId: branchId,
                message: `Merged ${branch.name} for ${label}`,
                changeOrderItemId: changeOrderId,
                revisionsAssigned,
                itemChanges,
              },
              userId,
              tx,
            )

            // 7. Publish the files of the versions this merge released. A file
            // the branch attached anywhere else is not on one of them.
            const filesPromoted = await FileService.promoteFilesToMain(
              branchId,
              [
                ...itemChanges
                  .filter((change) => change.changeType !== 'deleted')
                  .map((change) => change.itemId),
                // The draft a new item's first version was made from
                ...releasing.flatMap((bi) =>
                  bi.changeType === 'added' && bi.currentItemId
                    ? [bi.currentItemId]
                    : [],
                ),
              ],
              tx,
            )
            if (filesPromoted > 0) {
              serviceLogger.info(
                { filesPromoted },
                'Promoted files from the change-order branch to main',
              )
            }

            // 8. Check in whatever is still checked out on the branch, then
            // archive it. Inside the release, so a merge that fails — a
            // conflict, a serialization failure — leaves every lock where it
            // was: this used to run on the pool before validation, so a
            // release that went on to fail had already dropped them all, and
            // recorded none of it.
            await releaseBranchLocks(
              tx,
              { branchId, designId: branch.designId },
              'checked_in',
            )
            // What it attached to rows of main is settled with the last action
            // of the change order, which may release one of them yet.
            await BranchService.archiveBranch(branchId, tx, userId, {
              keepFilesOnSharedRows: true,
            })

            // 9. Record the design's merge on the change order. This has to
            // commit with the release itself: the retry guard in merge() trusts
            // mergeStatus to know a design is done, so a release that landed its
            // items but not its status would be re-released — with fresh
            // revisions — on the next attempt.
            await tx
              .update(changeOrderDesigns)
              .set({
                mergeStatus: 'merged',
                mergedAt: new Date(),
                mergeCommitId: commit.id,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(changeOrderDesigns.changeOrderId, changeOrderId),
                  eq(changeOrderDesigns.designId, branch.designId),
                ),
              )

            // 10. Describe what this merge changed, for MBOMs derived from this
            // design. Resolved here because this is the only scope that still
            // knows both the released item and the revision it superseded.
            //
            // Two reads for the whole payload rather than two per change. This
            // runs inside the serializable transaction, so every round trip here
            // is time the release spends holding its locks.
            const releasedIds = itemChanges.map((c) => c.itemId)
            const previousIds = itemChanges
              .map((c) => c.previousItemId)
              .filter((id): id is string => Boolean(id))

            const releasedById = new Map(
              releasedIds.length > 0
                ? (
                    await tx
                      .select()
                      .from(items)
                      .where(inArray(items.id, releasedIds))
                  ).map((row) => [row.id, row])
                : [],
            )
            const previousRevisionById = new Map(
              previousIds.length > 0
                ? (
                    await tx
                      .select({ id: items.id, revision: items.revision })
                      .from(items)
                      .where(inArray(items.id, previousIds))
                  ).map((row) => [row.id, row.revision])
                : [],
            )

            // 11. The per-item release facts, and the design's summary, on the
            // domain event log and in this transaction: each exists iff the
            // version reached main. `action` is null — this is branch content
            // merged rather than an affected-item action, which
            // `applyChangeAction` emits for itself. Publishing takes no lock:
            // `seq` is assigned when this transaction commits.
            const releasedFacts: Array<DesignReleasedPayload['items'][number]> =
              []

            for (const change of itemChanges) {
              const releasedRow = releasedById.get(change.itemId)
              if (!releasedRow) continue

              // Empty only for an item new in this release. A deletion names no
              // previous row because the row it retires is the one released
              // here, so the revision being retired is that row's own.
              const previousRevision = change.previousItemId
                ? (previousRevisionById.get(change.previousItemId) ?? '')
                : change.changeType === 'deleted'
                  ? releasedRow.revision
                  : ''

              upstreamItems.push({
                masterId: change.itemMasterId,
                itemNumber: releasedRow.itemNumber,
                name: releasedRow.name,
                itemType: releasedRow.itemType,
                previousRevision,
                newRevision: releasedRow.revision,
                changeType: change.changeType,
              })

              const fact = {
                itemId: change.itemId,
                previousItemId: change.previousItemId ?? null,
                masterId: change.itemMasterId,
                itemNumber: releasedRow.itemNumber,
                name: releasedRow.name,
                itemType: releasedRow.itemType,
                previousRevision,
                newRevision: releasedRow.revision,
                changeType: change.changeType,
                action: null,
              }
              releasedFacts.push(fact)
              await publishDomainEvent(tx, ITEM_RELEASED, {
                actorId: userId,
                subject: { id: change.itemId, masterId: change.itemMasterId },
                context: { designId: branch.designId, branchId },
                correlationId: changeOrderId,
                payload: { changeOrderId, designId: branch.designId, ...fact },
              })
            }

            // 12. The per-design summary — the fact the ERP hook keys on today
            // — atomically with the release itself. Unlike the post-commit
            // dispatches below, it cannot be lost to a crash, and it cannot
            // exist for a merge that rolled back. Last write of the
            // transaction.
            await publishDomainEvent(tx, DESIGN_RELEASED, {
              actorId: userId,
              subject: { id: branch.designId },
              context: { designId: branch.designId, branchId },
              correlationId: changeOrderId,
              payload: {
                changeOrderId,
                changeOrderLabel: label,
                designId: branch.designId,
                branchId,
                targetBranchId: mainBranch.id,
                mergeCommitId: commit.id,
                revisionsAssigned,
                items: releasedFacts,
              },
            })

            return {
              commit,
              revisionsAssigned,
              itemsMerged,
              itemsAdded,
              itemsDeleted,
              itemChanges,
              upstreamItems,
            }
          },
          { isolationLevel: 'serializable' },
        )
      },
      RELEASE_RETRIES,
      // Retryable signals beyond the classic serialization failure:
      // 40P01 (deadlock) is SERIALIZABLE contention wearing different
      // clothes, and 23505 (unique violation) is what a concurrent release
      // looks like when it commits between our snapshot and our write — the
      // items identity index checks committed data our snapshot cannot see,
      // so it fires before SSI gets the chance. The fresh attempt re-reads
      // main: a content-conflicting release surfaces as MergeConflictError
      // from the in-transaction check above, a content-neutral one (revision
      // bump only) re-resolves cleanly to the next free letter. A 23505 that
      // is a genuine data defect recurs identically and still surfaces once
      // retries exhaust.
      ['40001', '40P01', '23505'],
      RELEASE_PAUSE_MS,
    )

    // The work-instruction change alert and the superseded-revision watermark
    // used to be dispatched here, as two post-commit try/catch blocks. They are
    // now `consumed` extensions on `design.released`
    // (`extensions/core/`), which is strictly better in the one way that
    // matters and not worse in any: this block only ever ran on the
    // branch-merge path, so a change order releasing through the branchless or
    // state-only arm dispatched neither and nothing recorded that it was owed.
    // Keyed on the fact instead, they cover every arm, retry, catch up after an
    // outage, and park visibly rather than logging a warning nobody reads.
    //
    // The derived-design notification (`merge-observers.ts`) is the third candidate and stays inline
    // for this wave — see the note at its call site. It has the same
    // arm-blindness, which is recorded rather than fixed here, because moving
    // it is a payload question dressed as a dispatch question.

    // Post-release module hooks (e.g. an ERP connector syncing the released
    // design). The release has already committed, so a hook failure is logged —
    // and retried by whatever the hook queued — never rolled back into the
    // merge.
    //
    // **Deprecated, and kept deliberately.** `ReleaseHookRegistry` is
    // superseded by a `consumed` extension on `design.released`; see the note
    // on the registry itself for why. Nothing registers a hook any more — its
    // last registrant moved to a consumer — so this loop runs over nothing. It
    // stays one more release because the registry is documented public API,
    // and it stays *here*, on the
    // branch-merge path only: widening it to the other release arms would be
    // perpetuating the thing being retired.
    for (const hook of ReleaseHookRegistry.all()) {
      try {
        await hook.afterRelease({
          changeOrderId,
          designId: branch.designId,
          userId,
          changedItems: released.upstreamItems,
          revisionsAssigned: released.revisionsAssigned,
        })
      } catch (error) {
        serviceLogger.warn(
          { error, hook: hook.name },
          'Release hook failed after merge',
        )
      }
    }

    return {
      mergeCommit: released.commit,
      revisionsAssigned: released.revisionsAssigned,
      itemsMerged: released.itemsMerged,
      itemsAdded: released.itemsAdded,
      itemsDeleted: released.itemsDeleted,
      changedItems: released.upstreamItems,
    }
  }

  /**
   * Items on `main` that moved past a branch's base versions — the concurrent
   * modifications that make a merge unsafe to apply as-is.
   *
   * Compares each modified branch item's base (what main held when the branch
   * took its copy) against main's current version. What counts as a change is
   * `ConflictDetectionService.changesOnMain`, which the conflict list shows as
   * well: columns, extension fields, files and relationship lines.
   *
   * Called twice with different stakes: `validateMerge` runs it outside any
   * transaction for fail-fast UX and the release preview, and
   * `mergeBranchToMain` re-runs it as the first statement inside its
   * serializable transaction — the only read whose answer cannot go stale
   * before the merge commits. The items main has left alone, which are most of
   * them, cost a few lookups between them, because the in-transaction call
   * holds the release's locks while it runs.
   */
  private static async detectConcurrentModifications(
    changedBranchItems: Array<typeof branchItems.$inferSelect>,
    designId: string,
    release?: Parameters<typeof ConflictDetectionService.changesOnMain>[2],
  ): Promise<Array<MergeConflict>> {
    // Only an item taken from main can have been overtaken there. A usage an
    // earlier version brought in on the branch names itself as its base.
    const taken = changedBranchItems.filter(
      (bi) => bi.baseItemId !== null && bi.changeType !== 'added',
    )
    if (taken.length === 0) return []
    const onMain = await mainVersions(
      designId,
      taken.map((bi) => bi.itemMasterId),
      release?.tx,
    )

    const changedOnMain = await ConflictDetectionService.changesOnMain(
      taken,
      onMain,
      release,
    )

    const conflicts: Array<MergeConflict> = []
    for (const bi of taken) {
      const changes = changedOnMain.get(bi.id)
      if (!changes) continue
      const { base, ours, main, standing } = changes
      conflicts.push({
        itemId: bi.itemMasterId,
        itemNumber: (base ?? main ?? ours)?.itemNumber ?? '',
        reason: !main
          ? 'Item was deleted on main since branch creation'
          : main.id !== bi.baseItemId
            ? `Item was modified on main since branch creation (main has ${main.revision}, branch based on ${base?.revision ?? 'no version'})`
            : standing
              ? `Item was taken out of service on main (it is ${main.state} there)`
              : 'Item was modified on main since the branch took its copy',
        mainVersion: main?.id,
        branchBase: bi.baseItemId ?? undefined,
        conflictType: 'concurrent_modification',
      })
    }

    return conflicts
  }

  /**
   * The changes a release of this branch would merge, for telling of it
   * beforehand: not the copies that `merge` takes off the branch first.
   */
  private static async changesToRelease(branchId: string): Promise<
    Array<{
      branchItem: typeof branchItems.$inferSelect
      item: typeof items.$inferSelect | null
    }>
  > {
    const changed = await db
      .select({ branchItem: branchItems, item: items })
      .from(branchItems)
      .leftJoin(items, eq(branchItems.currentItemId, items.id))
      .where(
        and(
          eq(branchItems.branchId, branchId),
          isNotNull(branchItems.changeType),
        ),
      )
    const unneeded = await untouchedCopies(
      changed.map((c) => c.branchItem),
      { unneeded: true },
    )
    return changed.filter((c) => !unneeded.has(c.branchItem.id))
  }

  /**
   * Validate merge is possible (no conflicts)
   */
  static async validateMerge(branchId: string): Promise<MergeValidation> {
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      return {
        canMerge: false,
        conflicts: [
          {
            itemId: '',
            itemNumber: '',
            reason: 'Branch not found',
            conflictType: 'branch_not_found',
          },
        ],
        warnings: [],
        replacedByMains: new Map(),
      }
    }

    const conflicts: Array<MergeConflict> = []
    const warnings: Array<string> = []

    // Check for items still checked out
    const checkedOutItems = await db
      .select({
        branchItem: branchItems,
        item: items,
      })
      .from(branchItems)
      .leftJoin(items, eq(branchItems.currentItemId, items.id))
      .where(
        and(
          eq(branchItems.branchId, branchId),
          isNotNull(branchItems.checkedOutBy),
        ),
      )

    // Held checkouts are a warning, not a blocker: the release checks every
    // one of them in, inside its own transaction (`releaseBranchLocks`).
    // Reporting them as conflicts made the release preview say "cannot
    // release" for an ECO whose engineer simply still had an item open —
    // which is every ECO, since saving keeps the checkout.
    for (const { branchItem, item } of checkedOutItems) {
      // An item of another design stays unnamed, as further down
      const name =
        item && item.designId !== branch.designId
          ? 'An item of another design'
          : item?.itemNumber || branchItem.itemMasterId
      warnings.push(`${name} is still checked out; releasing will check it in`)
    }

    // Check for changes
    const changedItems = await this.changesToRelease(branchId)

    if (changedItems.length === 0) {
      conflicts.push({
        itemId: '',
        itemNumber: '',
        reason: 'No changes to merge',
        conflictType: 'no_changes',
      })
    }

    // Advisory like the check below; `mergeBranchToMain` enforces it. Neither
    // the item nor its number is given: the reader may not be able to open it.
    if ((await findForeignBranchItems([branchId])).length > 0) {
      conflicts.push({
        itemId: '',
        itemNumber: '',
        reason: FOREIGN_BRANCH_ITEM,
        conflictType: 'foreign_item',
      })
    }

    // Advisory as well: a release asks again in its transaction
    const replacedByMains: MergeValidation['replacedByMains'] = new Map()
    for (const duplicate of await findDuplicatesOnMain(branch)) {
      const { copy, onMain } = duplicate
      if (usesMains(duplicate)) {
        replacedByMains.set(copy.masterId, duplicate.onMain)
        warnings.push(
          `${copy.itemNumber} is in this design already (revision ${duplicate.onMain.revision}); the release uses that one`,
        )
        continue
      }
      conflicts.push({
        itemId: copy.masterId,
        itemNumber: copy.itemNumber,
        reason: duplicateReason(duplicate),
        mainVersion: onMain?.id,
        conflictType: 'concurrent_modification',
      })
    }

    // Check for concurrent modifications on main
    // If an item's base (what was on main when we branched) differs from main's current item,
    // someone else modified it while we were working on the ECO branch.
    //
    // This answer is advisory: nothing stops main moving between this check
    // and a release. `mergeBranchToMain` re-runs the same detection inside
    // its serializable transaction, which is the enforcement point.
    const mainBranch = await BranchService.getMainBranch(branch.designId)
    if (mainBranch) {
      conflicts.push(
        ...(await this.detectConcurrentModifications(
          changedItems.map((ci) => ci.branchItem),
          mainBranch.designId,
        )),
      )
    }

    return {
      canMerge: conflicts.length === 0,
      conflicts,
      warnings,
      replacedByMains,
    }
  }

  /**
   * What releasing a branch's version of each of these items changes on main:
   * the fields, and the lines it removes or changes, by the item's master.
   *
   * Read against main's current version and not against the branch's base, so a
   * branch whose base was moved on without main's changes, or that started from
   * an older version, shows what it lacks.
   *
   * One set of queries for the whole branch, however many items it revises.
   */
  private static async releaseChanges(
    revised: Array<typeof items.$inferSelect>,
    designId: string,
  ): Promise<
    Map<string, Pick<ReleasePreviewItem, 'lineChanges' | 'fieldChanges'>>
  > {
    if (revised.length === 0) return new Map()
    const onMain = await mainVersions(
      designId,
      revised.map((item) => item.masterId),
    )
    const versions = [...onMain.values(), ...revised]
    const content = await contentOf(versions)
    const lines = await linesOf(versions.map((version) => version.id))

    return new Map(
      revised.map((item) => {
        const main = onMain.get(item.masterId)
        const before = main && content.get(main.id)
        const after = content.get(item.id) ?? {}
        return [
          item.masterId,
          {
            lineChanges: main
              ? linesLost(lines.get(main.id) ?? [], lines.get(item.id) ?? [])
              : [],
            fieldChanges: before
              ? fieldsThatDiffer(before, after, { withDerived: true }).map(
                  (field) => ({
                    field,
                    before: before[field] ?? null,
                    after: after[field] ?? null,
                  }),
                )
              : [],
          },
        ]
      }),
    )
  }

  /**
   * Preview what will be merged/released: all of it, in every design. What a
   * reader who may not open all of them is shown is
   * `releasePreviewForViewer`'s to decide.
   */
  static async previewMerge(
    changeOrderId: string,
  ): Promise<WholeReleasePreview> {
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change order', changeOrderId)
    }

    const ecoDesigns =
      await ChangeOrderService.getChangeOrderDesigns(changeOrderId)

    // A change order that has finished has nothing left to preview, and
    // walking its branches anyway described the release it already did as a
    // release still to come. The branch rows survive the merge and their
    // current item IS the row now released on main, so the preview bumped
    // that revision a second time (B -> C) and `validateMerge` compared main
    // against the very row the merge had promoted onto it - reporting the
    // release as a concurrent modification of itself.
    //
    // Closed-ness and its reason come from the workflow instance, the same
    // source `canReachRelease` and `executeWorkflowTransition` read: isFinal
    // and finalKind, never a state name. 'Approved' is one workflow's label.
    const closure = await ChangeOrderService.getClosure(changeOrderId)
    const alreadyReleased =
      closure.finalKind === 'release' ||
      ecoDesigns.some((d) => d.mergeStatus === 'merged')

    if (closure.closed) {
      const message = alreadyReleased
        ? `${changeOrder.itemNumber} has already been released; nothing further will merge`
        : `${changeOrder.itemNumber} is closed in state "${changeOrder.state}"; nothing further will merge`
      return {
        designs: [],
        totalItems: 0,
        canRelease: false,
        validationIssues: [message],
        // About the change order itself, and so about no design
        issues: [{ message, designIds: [], blocks: true }],
        allConflicts: [],
        alreadyReleased,
        traceImpact: { suspectAfterRelease: 0, newlySuspect: 0, links: [] },
      }
    }

    const designs: ReleasePreview['designs'] = []
    let totalItems = 0
    const issues: Array<ReleaseIssue> = []
    // Said only of a design whose items the list does not release either
    const withoutChanges = new Map<string, ReleaseIssue>()
    const allConflicts: Array<MergeConflict> = []
    // Masters a branch will release. The affected-items pass below skips
    // them, exactly as `applyRemainingActions` does - the two enumerate the
    // same item from opposite ends, and deduplicating by item id instead of
    // by master listed a checked-out item twice: once as the branch working
    // copy and once as the released row it is based on.
    const seenMasterIds = new Set<string>()
    // Copies the release drops, and main's item that it uses instead: listed
    // from here on in the copy's place
    const replacedByMains = new Map<string, typeof items.$inferSelect>()
    const affectedItems =
      await ChangeOrderService.getAffectedItems(changeOrderId)
    const initialRevisionOverrides = new Map(
      affectedItems.flatMap((affected) =>
        affected.changeAction === 'release' &&
        affected.affectedItemMasterId &&
        affected.initialRevisionOverride
          ? [
              [
                affected.affectedItemMasterId,
                affected.initialRevisionOverride,
              ] as const,
            ]
          : [],
      ),
    )

    for (const changeOrderDesign of ecoDesigns) {
      if (!changeOrderDesign.branchId) {
        continue
      }

      const design = await DesignService.getById(changeOrderDesign.designId)

      // Get changed items on this branch
      const changedItems = await this.changesToRelease(
        changeOrderDesign.branchId,
      )

      for (const { branchItem } of changedItems) {
        seenMasterIds.add(branchItem.itemMasterId)
      }

      // Mirrors the retry guard in `mergeBranches`: a design recorded merged
      // is not merged again, so a release that failed part way through must
      // not preview the designs it already released as another revision bump.
      if (changeOrderDesign.mergeStatus === 'merged') continue

      const mainBranch = await BranchService.getMainBranch(
        changeOrderDesign.designId,
      )
      const previewItems: Array<ReleasePreviewItem> = []
      const releaseChanges = await this.releaseChanges(
        changedItems.flatMap(({ branchItem, item }) =>
          item && branchItem.changeType === 'modified' ? [item] : [],
        ),
        changeOrderDesign.designId,
      )

      // Validate this branch (includes conflict detection)
      const validation = await this.validateMerge(changeOrderDesign.branchId)
      for (const [masterId, onMain] of validation.replacedByMains) {
        replacedByMains.set(masterId, onMain)
      }

      for (const { branchItem, item } of changedItems) {
        if (!item || replacedByMains.has(branchItem.itemMasterId)) continue

        const previewScheme = await LifecycleService.getRevisionScheme(
          item.itemType,
        )
        // An approved first revision the item can no longer take is said here,
        // and is what the release would be refused for
        let approved = initialRevisionOverrides.get(branchItem.itemMasterId)
        const notAsApproved = approved
          ? await this.firstRevision(item, previewScheme, approved).then(
              () => null,
              (error: unknown) => {
                if (error instanceof ValidationError) return error.message
                throw error
              },
            )
          : null
        if (notAsApproved) {
          approved = undefined
          issues.push({
            message: notAsApproved,
            designIds: [changeOrderDesign.designId, item.designId],
            blocks: false,
          })
        }
        let currentRevision = item.revision
        let newRevision: string
        if (branchItem.changeType === 'added') {
          newRevision = await this.firstRevision(item, previewScheme, approved)
        } else if (branchItem.changeType === 'modified' && mainBranch) {
          // The helper the merge itself uses, so the letter shown here is the
          // letter assigned: a checked-out working copy carries a branch
          // placeholder revision, not the released one it is based on.
          const resolved = await this.resolveModifiedRevision(
            item,
            mainBranch.id,
            previewScheme,
            approved,
          )
          currentRevision = resolved.baseRevision ?? item.revision
          newRevision = resolved.newRevision
        } else if (branchItem.changeType === 'modified') {
          newRevision = RevisionService.getNextRevision(
            item.revision,
            previewScheme,
          )
        } else {
          // What a deletion retires is main's version, which keeps its revision
          const { designId } = changeOrderDesign
          const retired = await mainVersions(designId, [item.masterId])
          currentRevision =
            retired.get(item.masterId)?.revision ?? item.revision
          newRevision = currentRevision
        }

        previewItems.push({
          itemId: item.id,
          itemNumber: item.itemNumber,
          currentRevision,
          newRevision,
          changeType: branchItem.changeType as 'added' | 'modified' | 'deleted',
          ...releaseChanges.get(branchItem.itemMasterId),
        })
      }

      // Collect conflicts for this design
      const designConflicts = validation.conflicts.map((c) => ({
        ...c,
        designId: changeOrderDesign.designId,
        // Add design context to conflict reason if not already there
        reason: c.reason.includes(design?.name || '')
          ? c.reason
          : `${design?.name || 'Design'}: ${c.reason}`,
      }))
      allConflicts.push(...designConflicts)

      for (const c of validation.conflicts) {
        const blocks = c.conflictType !== 'no_changes'
        const issue = {
          message: `${design?.name || 'Design'}: ${c.reason}`,
          designIds: [changeOrderDesign.designId],
          blocks,
        }
        if (blocks) issues.push(issue)
        else withoutChanges.set(changeOrderDesign.designId, issue)
      }
      issues.push(
        ...validation.warnings.map((w) => ({
          message: `${design?.name || 'Design'}: ${w}`,
          designIds: [changeOrderDesign.designId],
          blocks: false,
        })),
      )

      designs.push({
        designId: changeOrderDesign.designId,
        designName: design?.name || 'Unknown',
        items: previewItems,
        conflicts: validation.conflicts,
      })

      totalItems += previewItems.length
    }

    // The merge has one more path this preview must mirror — without it an
    // initial-release ECO whose parts carry no branch content previews as
    // "0 items" and then releases them anyway: the affected-item actions,
    // applied to every listed master the branch merge does not release
    // (`applyAffectedItems` when no branch had changes, `applyRemainingActions`
    // after one did; the same actions either way). Each is a dry run of
    // `applyChangeAction`, the implementation the release will use.
    const designEntryById = new Map(designs.map((d) => [d.designId, d]))

    // The check `assertListsNothingForeign` makes, reported instead of thrown
    const foreign = await findForeignDraftsListed(changeOrderId)
    const foreignItemIds = new Set(foreign.map((draft) => draft.itemId))
    for (const draft of foreign) {
      issues.push({
        message: listedForeignDraftReason(draft),
        designIds: [draft.designId],
        blocks: true,
      })
    }

    for (const affected of affectedItems) {
      if (foreignItemIds.has(affected.affectedItemId ?? '')) continue
      const mains = replacedByMains.get(affected.affectedItemMasterId ?? '')
      const item = mains ?? affected.affectedItemDetails
      if (!affected.affectedItemId || !item) continue

      const action = affected.changeAction
      if (!isKnownChangeAction(action)) continue
      // By master, not by item id: the branch holds a different row of the
      // same item, and matching on ids reported both.
      const masterId =
        mains?.masterId ?? affected.affectedItemMasterId ?? item.masterId
      if (seenMasterIds.has(masterId)) continue

      const states = await LifecycleService.resolveActionStates(item.itemType)
      if (mains && !releaseActsOn(mains, states)) continue
      const outcome = await this.applyChangeAction(action, item, states, {
        dryRun: true,
        initialRevisionOverride: affected.initialRevisionOverride,
      })
      if (outcome.kind === 'invalid') {
        issues.push({
          message: `${item.itemNumber}: ${outcome.error}`,
          designIds: [item.designId],
          blocks: false,
        })
        continue
      }
      // Nothing observable would change — the merge's idempotent skip
      if (outcome.kind === 'noop') continue

      seenMasterIds.add(masterId)
      const previewItem: ReleasePreviewItem = {
        itemId: item.id,
        itemNumber: item.itemNumber,
        currentRevision: outcome.currentRevision,
        newRevision: outcome.newRevision,
        changeType: 'modified',
      }

      const designKey = item.designId ?? 'no-design'
      const entry = designEntryById.get(designKey)
      if (entry) {
        entry.items.push(previewItem)
      } else {
        const design = item.designId
          ? await DesignService.getById(item.designId)
          : null
        const created = {
          designId: designKey,
          designName: design?.name ?? 'No design',
          items: [previewItem],
          conflicts: [] as Array<MergeConflict>,
        }
        designEntryById.set(designKey, created)
        designs.push(created)
      }
      totalItems++
    }

    for (const [designId, issue] of withoutChanges) {
      if (!designEntryById.get(designId)?.items.length) issues.push(issue)
    }

    // The same check `merge()` makes, reported instead of thrown. It is the
    // one blocker a reviewer could otherwise not see until the release button
    // failed, after the ECO had been approved.
    const unlisted = await this.findUnlistedBranchContent(changeOrderId)
    // One sentence per design, so that each is about what one reader may open.
    const unlistedByDesign = new Map<string, typeof unlisted>()
    for (const row of unlisted) {
      const key = row.designIds.join()
      unlistedByDesign.set(key, [...(unlistedByDesign.get(key) ?? []), row])
    }
    for (const ofDesign of unlistedByDesign.values()) {
      issues.push({
        message:
          `${this.describeUnlistedBranchContent(ofDesign)} Add them to the ` +
          'change order, or discard the branch changes.',
        designIds: ofDesign[0]!.designIds,
        blocks: true,
      })
    }

    // Another refusal of the release, seen here first
    const nowhere = await linesToNowhere(changeOrderId)
    issues.push(...nowhere.map((line) => ({ ...line, blocks: true })))
    const leftBehind = describeFilesLeftBehind(
      await this.filesLeftBehind(changeOrderId, ecoDesigns),
    )
    issues.push(...leftBehind.map((file) => ({ ...file, blocks: true })))

    // Can release if a releasing transition is reachable AND there are no
    // blocking conflicts. Reachability comes from the workflow structure rather
    // than from comparing the item's state to the literal 'Approved' — that is
    // one workflow's choice of name, and flexible instances legitimately use
    // others, so the preview reported "cannot release" for every change order
    // whose approval state was called anything else.
    const blockingConflicts = allConflicts.filter(
      (c) => c.conflictType !== 'no_changes',
    )
    const canRelease =
      (await ChangeOrderService.canReachRelease(changeOrderId)) &&
      blockingConflicts.length === 0 &&
      unlisted.length === 0 &&
      nowhere.length === 0 &&
      leftBehind.length === 0 &&
      foreign.length === 0

    // Reported, never blocking: a stale claim is something to affirm or fix
    // after the release, and refusing the release would not make it truer.
    const traceImpact = await TraceImpactService.forChangeOrder(changeOrderId)

    return {
      designs,
      totalItems,
      canRelease,
      validationIssues: issues.map((issue) => issue.message),
      issues,
      allConflicts,
      alreadyReleased,
      traceImpact,
    }
  }
}
