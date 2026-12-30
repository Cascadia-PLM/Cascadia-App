// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  and,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  ne,
} from 'drizzle-orm'
import { db } from '../db'
import { withSerializableRetry } from '../db/retry'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  items,
  lifecycleInstances,
} from '../db/schema'
import { ConflictError } from '../errors'
import { ItemService } from '../items/services/ItemService'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { getTypeHandler } from '../items/type-handlers'
import { FileService } from '../vault/services/FileService'
import { chosenSide } from '../vault/services/file-merge'
import { mergeLinesFromMain, planLinesFromMain } from './item-structure'
import '../items/type-handlers/init'
import { BranchService } from './BranchService'
import { computeFieldChanges } from './CheckoutService'
import { CommitService } from './CommitService'
import { LifecycleService, isOutOfService } from './LifecycleService'
import { RevisionService } from './RevisionService'
import {
  duplicateReason,
  findDuplicatesOnMain,
  usesMains,
} from './duplicate-usages'
import { assertMainsCurrentVersion, mainVersions } from './main-version'
import { comparedFieldsOf, fieldsThatDiffer } from './version-content'
import { ThreadCacheService } from './ThreadCacheService'
import { changesInPlace, contentAsTaken, leftInPlace } from './version-taken'
import { freeWorkingRevision, untouchedCopies } from './working-copy'
import { expandSourceFieldChanges } from './software-source-changes'
import type { TransactionClient } from '../db'
import type { FieldChange } from './CommitService'
import type { ResolvedActionStates } from './LifecycleService'
import type { LineChange } from './line-merge'
import type { FileChange, FileMergeSide } from '../vault/services/file-merge'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import type {
  ConflictDetectionResult,
  FieldConflict,
  ItemConflict,
} from '@cascadia/commons/services/types/conflicts'
import { takeFirst } from '@/db/take-first'

/**
 * Columns that identify an item version, or say where it stands, rather than
 * describe it.
 *
 * A rebase writes merged *content* onto a working copy; it never re-identifies
 * it. `revision` in particular: the branch working revision is what the merge
 * recognises as unreleased, and the merged data carries the *base's* revision,
 * so copying it across would release the branch copy by accident. `state` for
 * the same reason: main's version is released and the copy is not.
 */
const VERSION_IDENTITY_COLUMNS = new Set([
  'id',
  'masterId',
  'itemNumber',
  'revision',
  'state',
  'designId',
  'commitId',
  'itemType',
  'isCurrent',
  'isDeleted',
  'deletedAt',
  'deletedBy',
  'lockedBy',
  'lockedAt',
  'createdAt',
  'createdBy',
])
// Wire types live in commons so the web can name them; re-exported so
// server callers keep importing them from here.
export type {
  ConflictType,
  ConflictSeverity,
  FieldConflict,
  ItemConflict,
  ConflictDetectionResult,
} from '@cascadia/commons/services/types/conflicts'

/**
 * Result of rebasing an item
 */
export interface RebaseResult {
  success: boolean
  itemMasterId: string
  newBaseItemId: string
  autoMerged: boolean
  manualResolutionRequired: boolean
  fieldConflicts: Array<FieldConflict>
  /**
   * The names of those `fieldConflicts` that are a file or a relationship
   * line. A field nobody answered for can be given a default; for one of these
   * that would drop somebody's work without having shown it to anyone.
   */
  attachedConflicts?: Array<string>
  error?: string
}

/**
 * What main changed about an item beyond its columns: a file or a relationship
 * line. Both read as the item's fields do in a conflict list, and both are
 * answered by name.
 */
type AttachedChange = Pick<FileChange, 'conflict' | 'display'>

/** Those both sides changed, in the form the item's fields conflict in. */
const conflictsIn = (changes: Array<AttachedChange>): Array<FieldConflict> =>
  changes.filter((change) => change.conflict).map((change) => change.display)

/** Of several merges and saves that wait together, one gets through a time. */
const MERGE_RETRIES = 6

/** A rebase or a pull, worked out and not yet written. */
interface WorkingCopyMerge {
  branchItem: typeof branchItems.$inferSelect
  ourItem: PersistedItem
  mainItem: PersistedItem
  copy: {
    data: Record<string, unknown>
    inPlace: boolean
    fieldChanges: Array<FieldChange>
  }
  sideOf: (change: AttachedChange) => FileMergeSide | null
  message: string
  userId: string
}

/** What happened to an item on main since the version a branch started from. */
export interface MainChanges {
  base: PersistedItem | null
  /** The branch's version. */
  ours: PersistedItem | null
  /** Main's version now; null when main has deleted the item. */
  main: PersistedItem | null
  /** The columns main changed. */
  fields: Array<string>
  files: Array<FileChange>
  lines: Array<LineChange>
  /**
   * Main took the item out of service: it is deleted there, or in a state no
   * release leaves a version in.
   */
  standing: FieldConflict | null
}

/** An item on a branch, and the version it was taken from. */
type TakenFromMain = Pick<
  typeof branchItems.$inferSelect,
  | 'id'
  | 'branchId'
  | 'itemMasterId'
  | 'baseItemId'
  | 'currentItemId'
  | 'changeType'
>

/** What main holds of it now (`mainVersions`). */
type MainsRow = Pick<typeof items.$inferSelect, 'id' | 'itemType' | 'state'>

/**
 * For the release, which asks inside its own transaction and has resolved the
 * lifecycles before it opened it.
 */
interface ReleaseContext {
  tx: TransactionClient
  states: ReadonlyMap<string, ResolvedActionStates>
}

const statesOf = async (itemType: string, release?: ReleaseContext) =>
  release?.states.get(itemType) ??
  (await LifecycleService.resolveActionStates(itemType))

// ============================================
// ConflictDetectionService
// ============================================

/**
 * Service for detecting and resolving conflicts between branches
 * Provides field-level conflict detection and cross-ECO awareness
 */
export class ConflictDetectionService {
  /**
   * Detect conflicts for an ECO before it can be approved/released.
   *
   * Only live branches are walked, here and in the cross-ECO pass. An
   * archived branch is finished work — released or cancelled — and cannot
   * conflict with anything; walking one described the release it had already
   * done as a conflict: its base is the row the merge replaced and main now
   * carries the row it promoted, so the two differ, and the release read as
   * a concurrent modification of itself. That blocked the retry of a release
   * whose workflow write had failed after the merge, the exact case the
   * release gate exists to let through.
   */
  static async detectConflictsForChangeOrder(
    changeOrderId: string,
  ): Promise<ConflictDetectionResult> {
    const result: ConflictDetectionResult = {
      hasConflicts: false,
      hasBlockingConflicts: false,
      conflicts: [],
      checkedAt: new Date(),
      summary: { total: 0, errors: 0, warnings: 0, info: 0 },
    }

    // Get all ECO branches
    const changeOrderBranches = await db
      .select()
      .from(branches)
      .where(
        and(
          eq(branches.changeOrderItemId, changeOrderId),
          eq(branches.branchType, 'eco'),
          eq(branches.isArchived, false),
        ),
      )

    // Check each branch for conflicts
    for (const branch of changeOrderBranches) {
      const branchConflicts = await this.detectConflictsForBranch(branch.id)
      result.conflicts.push(...branchConflicts.conflicts)
    }

    // Also check for conflicts between this ECO and other active ECOs
    const crossChangeOrderConflicts =
      await this.detectCrossChangeOrderConflicts(changeOrderId)
    result.conflicts.push(...crossChangeOrderConflicts)

    // Update summary
    result.hasConflicts = result.conflicts.length > 0
    result.hasBlockingConflicts = result.conflicts.some(
      (c) => c.severity === 'error',
    )
    result.summary.total = result.conflicts.length
    result.summary.errors = result.conflicts.filter(
      (c) => c.severity === 'error',
    ).length
    result.summary.warnings = result.conflicts.filter(
      (c) => c.severity === 'warning',
    ).length
    result.summary.info = result.conflicts.filter(
      (c) => c.severity === 'info',
    ).length

    return result
  }

  /**
   * Detect conflicts for a specific branch against main
   */
  static async detectConflictsForBranch(
    branchId: string,
  ): Promise<ConflictDetectionResult> {
    const result: ConflictDetectionResult = {
      hasConflicts: false,
      hasBlockingConflicts: false,
      conflicts: [],
      checkedAt: new Date(),
      summary: { total: 0, errors: 0, warnings: 0, info: 0 },
    }

    // Get the branch
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      result.conflicts.push({
        itemMasterId: '',
        itemNumber: '',
        itemName: null,
        conflictType: 'branch_not_found',
        severity: 'error',
        ourBranchItemId: '',
        ourItemId: '',
        ourRevision: '',
        ourBranchId: branchId,
        ourBranchName: 'Unknown',
        fieldConflicts: [],
        resolutionNotes: 'Branch not found',
      })
      result.hasConflicts = true
      result.hasBlockingConflicts = true
      result.summary.total = 1
      result.summary.errors = 1
      return result
    }

    // Get the main branch
    const mainBranch = await BranchService.getMainBranch(branch.designId)
    if (!mainBranch) {
      return result
    }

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

    for (const { branchItem, item } of checkedOutItems) {
      result.conflicts.push({
        itemMasterId: branchItem.itemMasterId,
        itemNumber: item?.itemNumber || 'Unknown',
        itemName: item?.name || null,
        conflictType: 'checkout',
        // Not blocking: the release checks in every item on the branch inside
        // its merge transaction (`releaseBranchLocks`), which is the documented
        // behaviour. Reporting this as an error meant an ECO could never be
        // released while anyone still held a checkout — and a checkout is held
        // for as long as the engineer keeps editing, since saving keeps it.
        // Still worth showing: someone has it open right now.
        severity: 'warning',
        ourBranchItemId: branchItem.id,
        ourItemId: branchItem.currentItemId || '',
        ourRevision: item?.revision || '',
        ourBranchId: branch.id,
        ourBranchName: branch.name,
        fieldConflicts: [],
        suggestedResolution: 'manual',
        resolutionNotes:
          'Still checked out; releasing the change order will check it in',
      })
    }

    // Get all items modified on this branch
    const branchModifications = await db
      .select({
        branchItem: branchItems,
        currentItem: items,
      })
      .from(branchItems)
      .leftJoin(items, eq(branchItems.currentItemId, items.id))
      .where(
        and(
          eq(branchItems.branchId, branchId),
          isNotNull(branchItems.changeType),
        ),
      )

    // An added item has no version on main to compare with. What can be there
    // is another item in its place, which another change order brought in.
    const ourBranchItemIds = new Map(
      branchModifications.map(({ branchItem }) => [
        branchItem.itemMasterId,
        branchItem.id,
      ]),
    )
    for (const duplicate of await findDuplicatesOnMain(branch)) {
      if (usesMains(duplicate)) continue
      const { copy, onMain, sameDefinition, differences } = duplicate
      result.conflicts.push({
        itemMasterId: copy.masterId,
        itemNumber: copy.itemNumber,
        itemName: copy.name,
        // Named so because it is answered as one: what the branch says of it,
        // or what main says
        conflictType: 'field_conflict',
        severity: 'error',
        ourBranchItemId: ourBranchItemIds.get(copy.masterId) ?? '',
        ourItemId: copy.id,
        ourRevision: copy.revision,
        ourBranchId: branch.id,
        ourBranchName: branch.name,
        theirItemId: onMain?.id,
        theirRevision: onMain?.revision,
        theirBranchId: mainBranch.id,
        theirBranchName: 'main',
        fieldConflicts: sameDefinition
          ? differences
          : [
              {
                fieldName: 'itemNumber',
                baseValue: null,
                ourValue: copy.itemNumber,
                theirValue: copy.itemNumber,
              },
            ],
        suggestedResolution: 'manual',
        resolutionNotes: `${duplicateReason(duplicate)}.`,
        settledBy: sameDefinition ? ['keep_theirs', 'skip'] : ['skip'],
      })
    }

    const unneeded = await untouchedCopies(
      branchModifications.map(({ branchItem }) => branchItem),
      { unneeded: true },
    )
    const comparable = branchModifications.filter(
      ({ branchItem }) =>
        branchItem.changeType !== 'added' && !unneeded.has(branchItem.id),
    )
    const onMain = await mainVersions(
      branch.designId,
      comparable.map(({ branchItem }) => branchItem.itemMasterId),
    )

    // For each modified item, check if main has changed since branch was created
    const changedOnMain = await this.changesOnMain(
      comparable.map(({ branchItem }) => branchItem),
      onMain,
    )
    for (const { branchItem, currentItem } of comparable) {
      if (!currentItem || !branchItem.currentItemId) continue

      const mainChanges = changedOnMain.get(branchItem.id)

      if (mainChanges) {
        const {
          base: baseItem,
          ours: ourFullItem,
          main,
          standing,
        } = mainChanges
        if (!ourFullItem) continue
        // Main's own row, or, once it is deleted there, nothing to compare
        const latestMainItem = main ?? baseItem ?? ourFullItem
        // The very version the branch started from: nothing of it to take in
        const retiredInPlace =
          main !== null && main.id === baseItem?.id && standing !== null
        const attached: Array<AttachedChange> = [
          ...mainChanges.files,
          ...mainChanges.lines,
        ]

        // Detect field-level conflicts using three-way comparison
        // (Software manifest conflicts are refined to per-file granularity)
        const fieldConflicts = await this.refineSourceConflicts(
          baseItem as unknown as Record<string, unknown> | null,
          ourFullItem as unknown as Record<string, unknown>,
          latestMainItem as unknown as Record<string, unknown>,
          this.detectFieldConflicts(
            baseItem as unknown as Record<string, unknown> | null,
            ourFullItem as unknown as Record<string, unknown>,
            latestMainItem as unknown as Record<string, unknown>,
          ),
        )
        fieldConflicts.push(...conflictsIn(attached))

        const hasFieldConflicts = fieldConflicts.length > 0

        // For concurrent modifications (no three-way conflicts), show what main changed
        // This helps users understand what they'll get when rebasing
        let displayFieldChanges = fieldConflicts
        if (!hasFieldConflicts) {
          displayFieldChanges = [
            ...this.getFieldDifferences(
              baseItem as unknown as Record<string, unknown> | null,
              ourFullItem as unknown as Record<string, unknown>,
              latestMainItem as unknown as Record<string, unknown>,
            ),
            ...attached.map((change) => change.display),
          ]
        }
        if (standing && !hasFieldConflicts) {
          displayFieldChanges = main
            ? [standing, ...displayFieldChanges]
            : [standing]
        }

        const conflict: ItemConflict = {
          itemMasterId: branchItem.itemMasterId,
          itemNumber: ourFullItem.itemNumber,
          itemName: ourFullItem.name ?? null,
          conflictType: hasFieldConflicts
            ? 'field_conflict'
            : 'concurrent_modification',
          // Blocking, because the merge blocks. `validateMerge` refuses to
          // merge a branch whose base has been overtaken on main — releasing
          // anyway would replace main's content with this branch's and
          // silently revert whatever the other change order released. Reporting
          // it as a warning meant the Conflicts tab said "proceed", the release
          // gate agreed, and the merge then failed with a hard error. Rebase or
          // pull from main first; both are offered on this conflict.
          severity: 'error',

          ourBranchItemId: branchItem.id,
          ourItemId: ourFullItem.id,
          ourRevision: ourFullItem.revision,
          ourBranchId: branch.id,
          ourBranchName: branch.name,

          theirItemId: main?.id,
          theirRevision: main?.revision,
          theirBranchId: mainBranch.id,
          theirBranchName: 'main',

          baseItemId: branchItem.baseItemId || undefined,
          baseRevision: baseItem?.revision,

          fieldConflicts: displayFieldChanges,
          suggestedResolution:
            hasFieldConflicts || !main || retiredInPlace ? 'manual' : 'rebase',
          ...(!main || retiredInPlace ? { settledBy: ['skip'] } : {}),
          resolutionNotes: !main
            ? 'Item was deleted on main. Skip it to take it out of this change order.'
            : retiredInPlace
              ? `Main has taken this item out of service: it is ${main.state} there. Skip it to take it out of this change order.`
              : (hasFieldConflicts
                  ? `${fieldConflicts.length} change(s) were made on both branches`
                  : 'Item was updated on main. Pull latest changes to incorporate them.') +
                (standing ? ` Its state on main is now ${main.state}.` : ''),
        }

        result.conflicts.push(conflict)
      }
    }

    // Update summary
    result.hasConflicts = result.conflicts.length > 0
    result.hasBlockingConflicts = result.conflicts.some(
      (c) => c.severity === 'error',
    )
    result.summary.total = result.conflicts.length
    result.summary.errors = result.conflicts.filter(
      (c) => c.severity === 'error',
    ).length
    result.summary.warnings = result.conflicts.filter(
      (c) => c.severity === 'warning',
    ).length
    result.summary.info = result.conflicts.filter(
      (c) => c.severity === 'info',
    ).length

    return result
  }

  /**
   * What main changed about each of these items (`compareWithMain`), by the
   * branch row's id. Those that nothing was changed about are not in it.
   *
   * Most items main has left alone, and that is seen of all of them at once.
   * Only what shows something is compared by itself.
   */
  static async changesOnMain(
    taken: Array<TakenFromMain>,
    onMain: ReadonlyMap<string, MainsRow>,
    release?: ReleaseContext,
  ): Promise<Map<string, MainChanges>> {
    const leftAlone = await this.leftAloneOnMain(taken, onMain, release)
    const changes = new Map<string, MainChanges>()
    for (const row of taken) {
      if (leftAlone.has(row.id)) continue
      const found = await this.compareWithMain(
        row,
        onMain.get(row.itemMasterId),
        release,
      )
      if (found) changes.set(row.id, found)
    }
    return changes
  }

  /**
   * Those `compareWithMain` finds nothing about at its first look, asked of all
   * of them together: main still holds the row the branch started from, in
   * service, unchanged, and with the files it had.
   */
  private static async leftAloneOnMain(
    taken: Array<TakenFromMain>,
    onMain: ReadonlyMap<string, MainsRow>,
    release?: ReleaseContext,
  ): Promise<Set<string>> {
    const inPlace: Array<{
      id: string
      branchId: string
      baseItemId: string
      ourItemId: string
    }> = []
    for (const row of taken) {
      const { id, branchId, baseItemId, currentItemId, changeType } = row
      const main = onMain.get(row.itemMasterId)
      if (!baseItemId || !currentItemId || main?.id !== baseItemId) continue
      if (
        changeType !== 'deleted' &&
        isOutOfService(main.state, await statesOf(main.itemType, release))
      ) {
        continue
      }
      inPlace.push({ id, branchId, baseItemId, ourItemId: currentItemId })
    }
    if (inPlace.length === 0) return new Set()
    const unchanged = await FileService.withoutFilesFromMain(
      await leftInPlace(inPlace, release?.tx),
      release?.tx,
    )
    return new Set(unchanged.map(({ id }) => id))
  }

  /**
   * What main changed about an item since the version a branch's copy was taken
   * from, or null when nothing did that a release of the branch could undo.
   *
   * The one comparison behind the conflict list, the release preview and the
   * release itself: a change one of them saw and another did not was either
   * refused without warning or released over in silence.
   *
   * A release rewrites the revision and the state of every version it touches,
   * so neither says that anybody changed the item. A state that no release
   * leaves a version in does: main has retired the item, or moved it on by
   * hand, and the branch's release would put it back into service. Main can do
   * that to the very version the branch started from, and then the state is
   * all there is to see: one from which nothing is released or revised.
   *
   * Asked only of what `leftAloneOnMain` does not settle. That is an earlier
   * look at the same, and whatever it is changed to do has to agree with this.
   */
  private static async compareWithMain(
    branchItem: TakenFromMain,
    onMain: MainsRow | undefined,
    release?: ReleaseContext,
  ): Promise<MainChanges | null> {
    const tx = release?.tx
    const { branchId, itemMasterId, baseItemId, currentItemId } = branchItem
    // Only an item with a base can have been overtaken; an added one has none
    if (!baseItemId || !currentItemId) return null

    const dbc = tx ?? db
    const inPlace = onMain?.id === baseItemId
    if (
      inPlace &&
      branchItem.changeType !== 'deleted' &&
      isOutOfService(onMain.state, await statesOf(onMain.itemType, release))
    ) {
      const [retired, ours] = await Promise.all([
        ItemService.findById(baseItemId, tx),
        ItemService.findById(currentItemId, tx),
      ])
      return {
        base: retired,
        ours,
        main: retired,
        fields: [],
        files: [],
        lines: [],
        standing: {
          fieldName: 'state',
          baseValue: null,
          ourValue: ours?.state ?? null,
          theirValue: onMain.state,
        },
      }
    }
    const filesFrom = async (theirItemId: string) => {
      const files = await FileService.planMergeFromMain({
        baseItemId,
        ourItemId: currentItemId,
        theirItemId,
        branchId,
        tx,
      })
      // A model converted from a file nobody touched is no change to the row
      return inPlace
        ? files.filter(
            ({ follows }) =>
              follows === null || files.some((file) => file.key === follows),
          )
        : files
    }
    // Left alone after all, which is all it takes to see it. A new version of a
    // file is the one change no commit records.
    if (
      inPlace &&
      !(await changesInPlace(baseItemId, currentItemId, tx)) &&
      (await filesFrom(baseItemId)).length === 0
    ) {
      return null
    }

    const [ours, main] = await Promise.all([
      ItemService.findById(currentItemId, tx),
      onMain ? ItemService.findById(onMain.id, tx) : null,
    ])
    const base = await this.versionTaken(baseItemId, ours, main, tx)

    if (!main) {
      // Gone only if the version that was current is marked so: an item may
      // also have left the design, or never have been on main.
      const deleted = (
        await dbc
          .select({ revision: items.revision })
          .from(items)
          .where(
            and(
              eq(items.masterId, itemMasterId),
              eq(items.isCurrent, true),
              eq(items.isDeleted, true),
            ),
          )
          .limit(1)
      ).at(0)
      // Deleted here as well: the two agree
      if (!deleted || branchItem.changeType === 'deleted') return null
      return {
        base,
        ours,
        main,
        fields: [],
        files: [],
        lines: [],
        standing: {
          fieldName: 'item on main',
          baseValue: base?.revision ?? deleted.revision,
          ourValue: ours?.revision ?? null,
          theirValue: 'deleted',
        },
      }
    }

    const [files, lines, states] = await Promise.all([
      filesFrom(main.id),
      planLinesFromMain({
        baseItemId,
        ourItemId: currentItemId,
        theirItemId: main.id,
        branchId,
        tx,
      }),
      statesOf(main.itemType, release),
    ])
    const fields = fieldsThatDiffer(
      base as unknown as Record<string, unknown> | null,
      main as unknown as Record<string, unknown>,
    )
    const standing =
      base?.state !== main.state &&
      main.state !== states.releaseState &&
      main.state !== states.reviseState
        ? {
            fieldName: 'state',
            baseValue: base?.state ?? null,
            ourValue: ours?.state ?? null,
            theirValue: main.state,
          }
        : null

    return fields.length > 0 ||
      files.length > 0 ||
      lines.length > 0 ||
      standing !== null
      ? { base, ours, main, fields, files, lines, standing }
      : null
  }

  /**
   * The version a branch started from, as it was when the branch took its copy.
   * Main may have changed that very row since, as long as it had released no
   * other: it can still hold it, or have released it, changes and all, from
   * another change order meanwhile.
   */
  private static async versionTaken(
    baseItemId: string | null,
    ours: PersistedItem | null,
    main: PersistedItem | null,
    tx?: TransactionClient,
  ): Promise<PersistedItem | null> {
    if (!baseItemId) return null
    const base =
      main?.id === baseItemId
        ? main
        : await ItemService.findById(baseItemId, tx)
    if (!base || !ours) return base
    return contentAsTaken(
      base as unknown as Record<string, unknown>,
      ours as unknown as Record<string, unknown>,
      await changesInPlace(base.id, ours.id, tx),
    ) as unknown as PersistedItem
  }

  /**
   * Sharpen Software manifest conflicts to per-file granularity.
   *
   * A raw three-way comparison reports one opaque `manifestId` conflict when
   * both branches changed the source tree. Here we diff each side's manifest
   * against the base: only paths changed *differently on both sides* are true
   * conflicts, emitted as one FieldConflict per file (fieldPath = the file).
   * If the two branches touched disjoint files, the manifestId conflict is
   * dropped entirely - the caller's existing logic then downgrades the item
   * to a concurrent-modification/cross-ECO warning instead of an error.
   */
  static async refineSourceConflicts(
    baseItem: Record<string, unknown> | null,
    ourItem: Record<string, unknown>,
    theirItem: Record<string, unknown>,
    fieldConflicts: Array<FieldConflict>,
  ): Promise<Array<FieldConflict>> {
    if (ourItem.itemType !== 'Software') return fieldConflicts
    const manifestConflict = fieldConflicts.find(
      (c) => c.fieldName === 'manifestId',
    )
    if (!manifestConflict) return fieldConflicts

    // Lazy import: SoftwareSourceService pulls in ItemService, which this
    // module must not import at top level.
    const { SoftwareSourceService } = await import('./SoftwareSourceService')

    const baseManifest = (baseItem?.manifestId as string | null) ?? null
    const [ourDiff, theirDiff] = await Promise.all([
      SoftwareSourceService.diffManifests(
        baseManifest,
        (ourItem.manifestId as string | null) ?? null,
      ),
      SoftwareSourceService.diffManifests(
        baseManifest,
        (theirItem.manifestId as string | null) ?? null,
      ),
    ])

    const theirByPath = new Map(theirDiff.map((d) => [d.path, d]))
    const perFile: Array<FieldConflict> = []
    for (const ours of ourDiff) {
      const theirs = theirByPath.get(ours.path)
      if (!theirs) continue
      // Same path changed on both sides - only a conflict if the results differ
      if ((ours.newHash ?? null) === (theirs.newHash ?? null)) continue
      perFile.push({
        fieldName: 'source',
        fieldPath: ours.path,
        baseValue: ours.oldHash ?? null,
        ourValue: ours.newHash ?? null,
        theirValue: theirs.newHash ?? null,
      })
    }

    return [
      ...fieldConflicts.filter((c) => c.fieldName !== 'manifestId'),
      ...perFile,
    ]
  }

  /**
   * Detect field-level conflicts between base, ours, and theirs using three-way comparison
   */
  static detectFieldConflicts(
    baseItem: Record<string, unknown> | null,
    ourItem: Record<string, unknown>,
    theirItem: Record<string, unknown>,
  ): Array<FieldConflict> {
    if (!baseItem) {
      // No base item - can't do three-way comparison
      return []
    }

    const conflicts: Array<FieldConflict> = []

    const allFields = new Set([
      ...Object.keys(baseItem),
      ...Object.keys(ourItem),
      ...Object.keys(theirItem),
    ])

    const isCompared = comparedFieldsOf(ourItem)
    for (const field of allFields) {
      if (!isCompared(field)) continue

      const baseVal = baseItem[field]
      const ourVal = ourItem[field]
      const theirVal = theirItem[field]

      const baseJson = JSON.stringify(baseVal)
      const ourJson = JSON.stringify(ourVal)
      const theirJson = JSON.stringify(theirVal)

      // Check if both branches modified this field differently
      const weChanged = ourJson !== baseJson
      const theyChanged = theirJson !== baseJson
      const differentChanges = ourJson !== theirJson

      if (weChanged && theyChanged && differentChanges) {
        // Both modified, with different values = conflict
        conflicts.push({
          fieldName: field,
          baseValue: baseVal,
          ourValue: ourVal,
          theirValue: theirVal,
        })
      }
    }

    return conflicts
  }

  /**
   * Get all field differences between versions (for informational display).
   * Unlike detectFieldConflicts which only returns true three-way conflicts,
   * this returns all fields where any version differs - useful for showing
   * users what changed on main during concurrent modifications.
   */
  static getFieldDifferences(
    baseItem: Record<string, unknown> | null,
    ourItem: Record<string, unknown>,
    theirItem: Record<string, unknown>,
  ): Array<FieldConflict> {
    if (!baseItem) {
      return []
    }

    const differences: Array<FieldConflict> = []

    const allFields = new Set([
      ...Object.keys(baseItem),
      ...Object.keys(ourItem),
      ...Object.keys(theirItem),
    ])

    const isCompared = comparedFieldsOf(ourItem)
    for (const field of allFields) {
      if (!isCompared(field)) continue

      const baseVal = baseItem[field]
      const ourVal = ourItem[field]
      const theirVal = theirItem[field]

      const baseJson = JSON.stringify(baseVal)
      const ourJson = JSON.stringify(ourVal)
      const theirJson = JSON.stringify(theirVal)

      // Include any field where theirs differs from base (main made a change)
      // or where ours differs from base (we made a change)
      const theyChanged = theirJson !== baseJson
      const weChanged = ourJson !== baseJson

      if (theyChanged || weChanged) {
        differences.push({
          fieldName: field,
          baseValue: baseVal,
          ourValue: ourVal,
          theirValue: theirVal,
        })
      }
    }

    return differences
  }

  /**
   * Detect conflicts between this ECO and other active ECOs.
   * Performs field-level comparison to detect actual conflicts (not just co-modification).
   * Field conflicts are blocking errors; simple co-modification is a warning.
   */
  private static async detectCrossChangeOrderConflicts(
    changeOrderId: string,
  ): Promise<Array<ItemConflict>> {
    const conflicts: Array<ItemConflict> = []

    // Get this ECO's branches to find working copies
    const ourBranches = await db
      .select()
      .from(branches)
      .where(
        and(
          eq(branches.changeOrderItemId, changeOrderId),
          eq(branches.branchType, 'eco'),
          eq(branches.isArchived, false),
        ),
      )

    if (ourBranches.length === 0) {
      return conflicts
    }

    // Get all items being modified by this ECO (from branchItems)
    const ourBranchIds = ourBranches.map((b) => b.id)
    const ourModifiedItems = await db
      .select({
        branchItem: branchItems,
        currentItem: items,
      })
      .from(branchItems)
      .leftJoin(items, eq(branchItems.currentItemId, items.id))
      .where(
        and(
          inArray(branchItems.branchId, ourBranchIds),
          isNotNull(branchItems.changeType),
        ),
      )

    if (ourModifiedItems.length === 0) {
      return conflicts
    }

    const ourMasterIds = ourModifiedItems.map((m) => m.branchItem.itemMasterId)

    if (ourMasterIds.length === 0) {
      return conflicts
    }

    // Find other active ECOs affecting the same items
    // Join to lifecycleInstances and check completedAt IS NULL to exclude closed ECOs
    const otherAffectedItems = await db
      .select({
        affectedItem: changeOrderAffectedItems,
        ecoItem: items,
      })
      .from(changeOrderAffectedItems)
      .innerJoin(items, eq(changeOrderAffectedItems.changeOrderId, items.id))
      .innerJoin(lifecycleInstances, eq(lifecycleInstances.itemId, items.id))
      .where(
        and(
          ne(changeOrderAffectedItems.changeOrderId, changeOrderId),
          inArray(changeOrderAffectedItems.affectedItemMasterId, ourMasterIds),
          isNull(lifecycleInstances.completedAt),
        ),
      )

    if (otherAffectedItems.length === 0) {
      return conflicts
    }

    // Group by item master ID
    const conflictsByItem = new Map<string, typeof otherAffectedItems>()
    for (const other of otherAffectedItems) {
      if (!other.affectedItem.affectedItemMasterId) continue
      const masterId = other.affectedItem.affectedItemMasterId
      const existing = conflictsByItem.get(masterId) || []
      existing.push(other)
      conflictsByItem.set(masterId, existing)
    }

    // For each conflicting item, get working copies and compare fields
    for (const [masterId, otherChangeOrders] of conflictsByItem) {
      // Get our working copy and base for this item
      const ourModified = ourModifiedItems.find(
        (m) => m.branchItem.itemMasterId === masterId,
      )
      if (
        !ourModified?.branchItem.currentItemId ||
        !ourModified.branchItem.baseItemId
      )
        continue

      // Get full item data including type-specific fields (e.g., description from parts table)
      const [ourFullItem, baseItem] = await Promise.all([
        ItemService.findById(ourModified.branchItem.currentItemId),
        ItemService.findById(ourModified.branchItem.baseItemId),
      ])
      if (!ourFullItem || !baseItem) continue

      for (const other of otherChangeOrders) {
        // Get the other ECO's branch and working copy for this item
        const otherChangeOrderBranches = await db
          .select()
          .from(branches)
          .where(
            and(
              eq(branches.changeOrderItemId, other.ecoItem.id),
              eq(branches.branchType, 'eco'),
              eq(branches.isArchived, false),
            ),
          )

        if (otherChangeOrderBranches.length === 0) continue

        const otherBranchIds = otherChangeOrderBranches.map((b) => b.id)
        const otherBranchItem = await db
          .select()
          .from(branchItems)
          .where(
            and(
              inArray(branchItems.branchId, otherBranchIds),
              eq(branchItems.itemMasterId, masterId),
              isNotNull(branchItems.changeType),
            ),
          )
          .limit(1)

        const otherBranchItemRecord = otherBranchItem.at(0)
        if (!otherBranchItemRecord?.currentItemId) {
          // Other ECO doesn't have a working copy yet, just show as co-modification warning
          conflicts.push({
            itemMasterId: masterId,
            itemNumber: ourFullItem.itemNumber,
            itemName: ourFullItem.name ?? null,
            conflictType: 'cross_eco',
            severity: 'warning',

            ourBranchItemId: ourModified.branchItem.id,
            ourItemId: ourFullItem.id,
            ourRevision: ourFullItem.revision,
            ourBranchId: ourModified.branchItem.branchId,
            ourBranchName: 'This ECO',

            theirEcoId: other.ecoItem.id,
            theirEcoNumber: other.ecoItem.itemNumber,
            theirBranchName: `ECO ${other.ecoItem.itemNumber}`,

            fieldConflicts: [],
            suggestedResolution: 'coordinate',
            resolutionNotes: `This item is also being modified by ${other.ecoItem.itemNumber}. Coordinate with that ECO's owner.`,
          })
          continue
        }

        // Get full item data for other ECO's working copy
        const otherFullItem = await ItemService.findById(
          otherBranchItemRecord.currentItemId,
        )
        if (!otherFullItem) continue

        // Both ECOs have working copies - do three-way field comparison
        // Base = common ancestor (what both branched from)
        // Ours = our working copy
        // Theirs = other ECO's working copy
        // (Software manifest conflicts are refined to per-file granularity)
        const fieldConflicts = await this.refineSourceConflicts(
          baseItem as unknown as Record<string, unknown>,
          ourFullItem as unknown as Record<string, unknown>,
          otherFullItem as unknown as Record<string, unknown>,
          this.detectFieldConflicts(
            baseItem as unknown as Record<string, unknown>,
            ourFullItem as unknown as Record<string, unknown>,
            otherFullItem as unknown as Record<string, unknown>,
          ),
        )

        const hasFieldConflicts = fieldConflicts.length > 0

        // For cross-ECO without true conflicts, show all field differences
        let displayFieldChanges = fieldConflicts
        if (!hasFieldConflicts) {
          displayFieldChanges = this.getFieldDifferences(
            baseItem as unknown as Record<string, unknown>,
            ourFullItem as unknown as Record<string, unknown>,
            otherFullItem as unknown as Record<string, unknown>,
          )
        }

        conflicts.push({
          itemMasterId: masterId,
          itemNumber: ourFullItem.itemNumber,
          itemName: ourFullItem.name ?? null,
          conflictType: hasFieldConflicts ? 'field_conflict' : 'cross_eco',
          severity: hasFieldConflicts ? 'error' : 'warning',

          ourBranchItemId: ourModified.branchItem.id,
          ourItemId: ourFullItem.id,
          ourRevision: ourFullItem.revision,
          ourBranchId: ourModified.branchItem.branchId,
          ourBranchName: 'This ECO',

          theirItemId: otherFullItem.id,
          theirRevision: otherFullItem.revision,
          theirEcoId: other.ecoItem.id,
          theirEcoNumber: other.ecoItem.itemNumber,
          theirBranchName: `ECO ${other.ecoItem.itemNumber}`,

          baseItemId: ourModified.branchItem.baseItemId,
          baseRevision: baseItem.revision,

          fieldConflicts: displayFieldChanges,
          suggestedResolution: hasFieldConflicts ? 'coordinate' : 'coordinate',
          resolutionNotes: hasFieldConflicts
            ? `${displayFieldChanges.length} field(s) modified differently by both ECOs. Coordinate with ${other.ecoItem.itemNumber} owner to resolve.`
            : `This item is also being modified by ${other.ecoItem.itemNumber}. Coordinate with that ECO's owner.`,
        })
      }
    }

    return conflicts
  }

  /**
   * Is this branch item's current version the branch's own working copy?
   *
   * Two shapes reach a rebase. After `createRevisionWorkingCopy` — the normal
   * post-remediation shape, minted eagerly when an item joins an ECO —
   * `currentItemId` points at a branch-local row carrying
   * `getWorkingRevision(branchId)`, and `baseItemId` at the released row it was
   * taken from. After a plain checkout, `currentItemId` still points at the
   * shared released row, which is also the base.
   *
   * Only the first shape can be written in place; the second must mint the
   * working copy, because the row it points at belongs to main.
   */
  private static isBranchWorkingCopy(
    bi: typeof branchItems.$inferSelect,
    ourItem: { id: string; revision: string },
  ): boolean {
    return (
      RevisionService.isWorkingRevision(ourItem.revision) &&
      ourItem.id !== bi.baseItemId
    )
  }

  /**
   * Write merged values onto the working copy that already exists.
   *
   * The alternative — inserting a second row carrying the same
   * `-{branchId8}` revision — violates the items unique constraint
   * (`item_number`, `revision`, `design_id`, `item_type`, NULLS NOT
   * DISTINCT), so the whole rebase rolled back as a 23505. That is the defect
   * this exists to close: the *normal* case, an item revised on an ECO branch,
   * could never be rebased or pulled at all.
   *
   * `content` is without `VERSION_IDENTITY_COLUMNS`: a rebase re-bases a
   * version, it does not re-identify one, and the merged record carries the
   * base's identity by construction.
   */
  private static async applyMergedDataInPlace(
    tx: TransactionClient,
    workingCopy: { id: string; itemType: string },
    content: Record<string, unknown>,
    userId: string,
  ): Promise<void> {
    const itemColumns = getTableColumns(items)
    const coreUpdate: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(content)) {
      if (key in itemColumns) coreUpdate[key] = value
    }
    coreUpdate.modifiedAt = new Date()
    coreUpdate.modifiedBy = userId

    await tx.update(items).set(coreUpdate).where(eq(items.id, workingCopy.id))

    // Extension fields, the same way `saveChanges` writes them. Every type
    // handler's `update` recognises the keys its `insert` does — the two
    // exceptions (physical-part's identity columns, work-instruction's
    // attachment-derived ones) are not extension-row columns at all, so
    // nothing the insert path would have carried is dropped here.
    const typeHandler = getTypeHandler(workingCopy.itemType)
    if (typeHandler) {
      const { itemId: _ignored, ...extFields } = content
      await typeHandler.update(workingCopy.id, extFields, tx)
    }
  }

  /**
   * Rebase an item's working copy onto a newer base version
   * Attempts auto-merge for non-conflicting changes
   */
  static async rebaseItem(
    branchItemId: string,
    newBaseItemId: string,
    userId: string,
    resolutions?: Record<string, unknown>, // Field name -> resolved value
  ): Promise<RebaseResult> {
    const branchItemResult = await db
      .select()
      .from(branchItems)
      .where(eq(branchItems.id, branchItemId))
      .limit(1)

    const bi = branchItemResult[0]
    if (!bi) {
      return {
        success: false,
        itemMasterId: '',
        newBaseItemId,
        autoMerged: false,
        manualResolutionRequired: false,
        fieldConflicts: [],
        error: 'Branch item not found',
      }
    }

    // A rebase rewrites the branch's working copy, which an archived branch
    // does not allow. Its commit would be refused as well, but only once the
    // conflicts had been answered. Thrown rather than returned as a failed
    // result: it is not a conflict anyone can resolve.
    const branch = await BranchService.getById(bi.branchId)
    if (branch) {
      BranchService.assertNotArchived(branch, 'rebaseItem')
    }
    await assertMainsCurrentVersion(branchItemId, newBaseItemId, userId)

    // Get current working copy, new base, and old base
    const [ourItem, newBase] = await Promise.all([
      bi.currentItemId ? ItemService.findById(bi.currentItemId) : null,
      ItemService.findById(newBaseItemId),
    ])
    const oldBase = await this.versionTaken(bi.baseItemId, ourItem, newBase)

    if (!ourItem || !newBase) {
      return {
        success: false,
        itemMasterId: bi.itemMasterId,
        newBaseItemId,
        autoMerged: false,
        manualResolutionRequired: false,
        fieldConflicts: [],
        error: 'Could not find required items',
      }
    }

    // Detect field conflicts using three-way comparison
    const fieldConflicts = this.detectFieldConflicts(
      oldBase as unknown as Record<string, unknown> | null,
      ourItem as unknown as Record<string, unknown>,
      newBase as unknown as Record<string, unknown>,
    )
    const attached = await this.attachedChanges(bi, ourItem.id, newBaseItemId)
    const attachedConflicts = conflictsIn(attached)
    fieldConflicts.push(...attachedConflicts)

    // A field left out of the resolutions takes main's value. A file or a line
    // may not: whichever one that dropped, nobody would have been asked.
    const unanswered = attached.some(
      (change) => change.conflict && !chosenSide(change, resolutions),
    )
    if (fieldConflicts.length > 0 && (!resolutions || unanswered)) {
      // Conflicts exist and no resolutions provided - return for manual resolution
      return {
        success: false,
        itemMasterId: bi.itemMasterId,
        newBaseItemId,
        autoMerged: false,
        manualResolutionRequired: true,
        fieldConflicts,
        attachedConflicts: attachedConflicts.map((c) => c.fieldName),
        error: 'Manual resolution required for field conflicts',
      }
    }

    // Merge the fields: main's values, with the branch's changes on top
    const mergedData: Record<string, unknown> = {
      ...(newBase as unknown as Record<string, unknown>),
    }
    const ourChanges = this.getChangesFromBase(
      oldBase as unknown as Record<string, unknown> | null,
      ourItem as unknown as Record<string, unknown>,
    )
    for (const [field, value] of Object.entries(ourChanges)) {
      const hasConflict = fieldConflicts.some((c) => c.fieldName === field)
      if (!hasConflict) {
        // No conflict - apply our change
        mergedData[field] = value
      } else if (resolutions && field in resolutions) {
        // Conflict resolved - apply resolution
        mergedData[field] = resolutions[field]
      }
      // If conflict and no resolution, keep newBase value
    }
    const copy = await this.planWorkingCopy(bi, ourItem, mergedData)

    await this.applyToWorkingCopy({
      branchItem: bi,
      ourItem,
      mainItem: newBase,
      copy,
      sideOf: (change) => chosenSide(change, resolutions),
      message: `Rebased ${ourItem.itemType} ${ourItem.itemNumber} onto main (${newBase.revision})`,
      userId,
    })

    return {
      success: true,
      itemMasterId: bi.itemMasterId,
      newBaseItemId,
      autoMerged: fieldConflicts.length === 0,
      manualResolutionRequired: false,
      fieldConflicts: [],
    }
  }

  /** The files and the relationship lines main changed under a branch item. */
  private static async attachedChanges(
    branchItem: typeof branchItems.$inferSelect,
    ourItemId: string,
    mainItemId: string,
  ): Promise<Array<AttachedChange>> {
    const versions = {
      baseItemId: branchItem.baseItemId,
      ourItemId,
      theirItemId: mainItemId,
      branchId: branchItem.branchId,
    }
    const [files, lines] = await Promise.all([
      FileService.planMergeFromMain(versions),
      planLinesFromMain(versions),
    ])
    return [...files, ...lines]
  }

  /**
   * The working copy a rebase or a pull will leave behind, worked out before
   * their transaction opens: the content it holds, whether it exists already,
   * and the field changes its commit records.
   *
   * Two shapes. The branch has its own copy in the normal case
   * (`createRevisionWorkingCopy` mints one when the item joins the change
   * order), and that row is written; a second row with this branch's working
   * revision would break the items unique constraint. After a plain checkout
   * `currentItemId` still names the released row, which belongs to main, and
   * the copy has to be minted, as a first save would mint it: at the working
   * revision, in the lifecycle's initial state.
   */
  private static async planWorkingCopy(
    branchItem: typeof branchItems.$inferSelect,
    ourItem: PersistedItem,
    mergedData: Record<string, unknown>,
  ): Promise<{
    data: Record<string, unknown>
    inPlace: boolean
    fieldChanges: Array<FieldChange>
  }> {
    const ours = ourItem as unknown as Record<string, unknown>
    const inPlace = this.isBranchWorkingCopy(branchItem, ourItem)
    const data = inPlace
      ? Object.fromEntries(
          Object.entries(mergedData).filter(
            ([key]) => !VERSION_IDENTITY_COLUMNS.has(key),
          ),
        )
      : {
          ...mergedData,
          // The branch-scoped working revision is what the merge recognises as
          // an unreleased copy; a literal 'DRAFT' sent it down the legacy path
          // where it minted a revision from that marker text.
          revision: RevisionService.getWorkingRevision(branchItem.branchId),
          state: await LifecycleService.getInitialStateId(ourItem.itemType),
        }
    return {
      data,
      inPlace,
      fieldChanges: await expandSourceFieldChanges(
        ourItem.itemType,
        computeFieldChanges(ours, { ...ours, ...data }, ourItem.itemType),
      ),
    }
  }

  /**
   * The transaction of a rebase or a pull.
   *
   * Everybody who changes an item of a change order commits to its branch, and
   * so do these two. They take that row with their first statement, behind the
   * rows of the item itself, which is the order every other writer takes them
   * in. Somebody saving another item meanwhile then waits for this merge to
   * end instead of undoing it.
   *
   * Repeatable read, so that nothing read in here changes while it is merged.
   * The price is that a transaction which had to wait for one of the locks
   * cannot go on, because what it waited for is newer than what it reads; it
   * is started again. What was worked out beforehand is not worked out anew,
   * so each start checks that it still holds, and refuses if it does not.
   */
  private static async applyToWorkingCopy(
    merge: WorkingCopyMerge,
  ): Promise<{ itemId: string }> {
    const { branchItem, mainItem, userId } = merge
    const written = await withSerializableRetry(
      () =>
        db.transaction(
          async (tx) => {
            await tx
              .select({ id: branchItems.id })
              .from(branchItems)
              .innerJoin(items, eq(items.id, branchItems.currentItemId))
              .innerJoin(branches, eq(branches.id, branchItems.branchId))
              .where(eq(branchItems.id, branchItem.id))
              .for('no key update', { of: [branchItems, items, branches] })

            // Again under the locks: main or the checkout may have moved
            await assertMainsCurrentVersion(
              branchItem.id,
              mainItem.id,
              userId,
              tx,
            )
            await this.assertUnchanged(merge, tx)
            return await this.writeWorkingCopy(merge, tx)
          },
          { isolationLevel: 'repeatable read' },
        ),
      MERGE_RETRIES,
      ['40001', '40P01'],
    )
    ThreadCacheService.invalidateForItemsSoon(written.touchedItemIds)
    return written
  }

  /**
   * What goes in was worked out before the transaction. If the copy was saved,
   * or rebased by somebody else, since then, writing it would undo that; and
   * if main's version was, it would bring in what main no longer says.
   */
  private static async assertUnchanged(
    { branchItem, ourItem, mainItem }: WorkingCopyMerge,
    tx: TransactionClient,
  ): Promise<void> {
    const now = (
      await tx
        .select({
          currentItemId: branchItems.currentItemId,
          baseItemId: branchItems.baseItemId,
        })
        .from(branchItems)
        .where(eq(branchItems.id, branchItem.id))
    ).at(0)
    const saved = new Map(
      (
        await tx
          .select({ id: items.id, modifiedAt: items.modifiedAt })
          .from(items)
          .where(inArray(items.id, [ourItem.id, mainItem.id]))
      ).map((item) => [item.id, item.modifiedAt.getTime()]),
    )
    const asRead = ({ id, modifiedAt }: PersistedItem) =>
      saved.get(id) === modifiedAt.getTime()

    if (
      now?.currentItemId !== ourItem.id ||
      now.baseItemId !== branchItem.baseItemId ||
      !asRead(ourItem) ||
      !asRead(mainItem)
    ) {
      throw new ConflictError(
        `${ourItem.itemNumber} was changed in the meantime. Look at it again, then repeat this`,
        { operation: 'applyToWorkingCopy' },
      )
    }
  }

  /**
   * Write what a rebase or a pull merged: the content, the files and the
   * relationship lines, on the branch's working copy, with main's version as
   * its base from here on.
   *
   * The copy is an ordinary one afterwards, whichever way it came about. The
   * branch row says 'modified', because a row without a change type is neither
   * shown nor released, and the next save on it would mint a second copy.
   */
  private static async writeWorkingCopy(
    merge: WorkingCopyMerge,
    tx: TransactionClient,
  ): Promise<{ itemId: string; touchedItemIds: Array<string> }> {
    const { branchItem, ourItem, mainItem, copy, sideOf, userId } = merge
    const { baseItemId, branchId } = branchItem

    let itemId = ourItem.id
    if (copy.inPlace) {
      await this.applyMergedDataInPlace(tx, ourItem, copy.data, userId)
    } else {
      itemId = await this.mintWorkingCopy(tx, branchItem, ourItem, copy.data, {
        userId,
      })
    }

    // The copy holds the branch's own files and lines, uploads and edits made
    // during the change order included. What main released since is merged in.
    await FileService.mergeFilesFromMain({
      baseItemId,
      ourItemId: ourItem.id,
      theirItemId: mainItem.id,
      targetItemId: itemId,
      branchId,
      userId,
      sideOf,
      tx,
    })
    const lines = await mergeLinesFromMain({
      baseItemId,
      workingCopy: { ...ourItem, id: itemId },
      theirItemId: mainItem.id,
      branchId,
      userId,
      sideOf,
      tx,
    })

    await tx
      .update(branchItems)
      .set({
        currentItemId: itemId,
        baseItemId: mainItem.id,
        changeType: branchItem.changeType ?? 'modified',
      })
      .where(eq(branchItems.id, branchItem.id))

    const commit = await CommitService.create(
      {
        branchId,
        message: merge.message,
        itemChanges: [
          {
            itemId,
            changeType: 'modified',
            // Tells when the copy last took main's version in, for as long as
            // main goes on changing that very row (`version-taken.ts`)
            previousItemId: copy.inPlace ? mainItem.id : ourItem.id,
            fieldChanges: [...copy.fieldChanges, ...lines.fieldChanges],
          },
        ],
      },
      userId,
      tx,
    )
    await tx
      .update(items)
      .set({ commitId: commit.id })
      .where(eq(items.id, itemId))

    return { itemId, touchedItemIds: [itemId, ...lines.targetIds] }
  }

  /**
   * Mint the branch's working copy of an item it has only checked out.
   * Returns its id.
   */
  private static async mintWorkingCopy(
    tx: TransactionClient,
    branchItem: typeof branchItems.$inferSelect,
    ourItem: PersistedItem,
    data: Record<string, unknown>,
    { userId }: { userId: string },
  ): Promise<string> {
    const { branchId } = branchItem
    await freeWorkingRevision(branchId, ourItem, userId, tx)
    const newWorkingCopy = takeFirst(
      await tx
        .insert(items)
        .values({
          ...(data as typeof items.$inferInsert),
          id: undefined,
          masterId: branchItem.itemMasterId,
          isCurrent: false,
          modifiedAt: new Date(),
          modifiedBy: userId,
        })
        .returning(),
    )

    // The merged record carries extension fields (weight, manifestId,
    // ...) that the items insert drops. Without this the rebased copy
    // loses all type-specific data.
    const typeHandler = getTypeHandler(newWorkingCopy.itemType)
    if (typeHandler) {
      const { itemId: _ignored, ...extFields } = data
      await typeHandler.insert(newWorkingCopy.id, extFields, tx)
      // The extension *row* is the merged data, so this deliberately does
      // not go through `copyTypeSpecificData`. Content a type keeps in
      // child tables is not part of that merge and still has to be
      // carried, from the copy being rebased — the same authority the
      // files and relationships below are taken from.
      await typeHandler.copyChildren?.(ourItem.id, newWorkingCopy.id, tx)
    }

    // Minting a version row starts it with no files and no lines unless they
    // are carried, like every other step that mints one. They come from the
    // copy being rebased, because sourcing them from the new base would
    // silently discard what was uploaded and edited during the change order.
    await FileService.copyFilesToItem({
      sourceItemId: ourItem.id,
      targetItemId: newWorkingCopy.id,
      visibleOn: { branchId },
      branchId,
      tx,
    })
    await ItemRelationshipService.copyRelationshipsToItem({
      sourceItemId: ourItem.id,
      targetItemId: newWorkingCopy.id,
      userId,
      tx,
    })
    return newWorkingCopy.id
  }

  /**
   * Pull all changes from main into a branch item's working copy.
   * Unlike rebaseItem which does three-way merge, this simply accepts all of main's
   * field values (main always wins). Used for non-conflicting concurrent modifications.
   * Files and relationship lines are merged as a rebase merges them, and one that
   * both sides changed is refused: a pull has no way to ask which to keep.
   *
   * @param branchItemId - The branch item to update
   * @param mainItemId - The current item on main to pull from
   * @param userId - User performing the operation
   * @returns Result indicating success/failure
   */
  static async pullChangesFromMain(
    branchItemId: string,
    mainItemId: string,
    userId: string,
  ): Promise<{
    success: boolean
    itemMasterId: string
    newItemId?: string
    error?: string
  }> {
    // Get the branch item
    const branchItemResult = await db
      .select()
      .from(branchItems)
      .where(eq(branchItems.id, branchItemId))
      .limit(1)

    const bi = branchItemResult[0]
    if (!bi) {
      return {
        success: false,
        itemMasterId: '',
        error: 'Branch item not found',
      }
    }

    // Same reason as `rebaseItem`: a pull rewrites the working copy, and
    // neither commits nor checks out
    const branch = await BranchService.getById(bi.branchId)
    if (branch) {
      BranchService.assertNotArchived(branch, 'pullChangesFromMain')
    }
    await assertMainsCurrentVersion(branchItemId, mainItemId, userId)

    // Get our current working copy and main's item
    const [ourItem, mainItem] = await Promise.all([
      bi.currentItemId ? ItemService.findById(bi.currentItemId) : null,
      ItemService.findById(mainItemId),
    ])

    if (!ourItem || !mainItem) {
      return {
        success: false,
        itemMasterId: bi.itemMasterId,
        error: 'Could not find required items',
      }
    }

    // Main wins on fields, and nothing is lost by it that main does not have.
    // A file or a line changed on both sides is different: either answer drops
    // one.
    const contested = conflictsIn(
      await this.attachedChanges(bi, ourItem.id, mainItemId),
    )
    if (contested.length > 0) {
      return {
        success: false,
        itemMasterId: bi.itemMasterId,
        error: `Changed on main and on this branch: ${contested.map((conflict) => conflict.fieldName).join(', ')}. Rebase instead, and choose which to keep.`,
      }
    }

    // Main's data, whole: main wins for all fields
    const copy = await this.planWorkingCopy(bi, ourItem, {
      ...(mainItem as unknown as Record<string, unknown>),
    })

    const written = await this.applyToWorkingCopy({
      branchItem: bi,
      ourItem,
      mainItem,
      copy,
      sideOf: () => null,
      message: `Pulled ${ourItem.itemType} ${ourItem.itemNumber} from main (${mainItem.revision})`,
      userId,
    })

    return {
      success: true,
      itemMasterId: bi.itemMasterId,
      newItemId: written.itemId,
    }
  }

  /**
   * Get fields that changed from base to current
   */
  private static getChangesFromBase(
    base: Record<string, unknown> | null,
    current: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!base) return { ...current }

    const changes: Record<string, unknown> = {}

    const isCompared = comparedFieldsOf(current)
    for (const [field, value] of Object.entries(current)) {
      if (!isCompared(field)) continue
      if (JSON.stringify(base[field]) !== JSON.stringify(value)) {
        changes[field] = value
      }
    }

    return changes
  }
}
