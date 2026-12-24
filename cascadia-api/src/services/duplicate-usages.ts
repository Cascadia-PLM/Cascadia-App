// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * An item a branch adds and main has by now as well.
 *
 * Two change orders that need the same part from another design each bring in a
 * copy of their own, and neither can see the other's. The first to be released
 * puts its copy on main, and the second would put another item with the same
 * number beside it. So a design has one usage of a definition:
 *
 * - A copy that says the same as main's item is not released. What names it
 *   names main's item instead, and the change order lists that.
 * - One that says something else is a conflict, and somebody decides.
 * - An item that only has the number is a conflict too: a release gives a
 *   number out once.
 *
 * `findDuplicatesOnMain` is the one comparison, for the conflict list, the
 * release preview and the release. `retireCopies` is the one way a copy leaves
 * its branch, whether a release, a resolution or a discard takes it off.
 */

import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  ne,
  not,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  itemRelationships,
  items,
  vaultFiles,
} from '../db/schema'
import {
  ConflictError,
  MergeConflictError,
  NotFoundError,
  ResourceLockedError,
  ValidationError,
} from '../errors'
import {
  ITEM_DELETED,
  RELATIONSHIP_ADDED,
  RELATIONSHIP_REMOVED,
  publishDomainEvent,
} from '../events'
import { runRelationshipEffects } from '../items/relationship-effects'
import { publishStructureEdges } from '../items/structure-events'
import { carryAffirmation } from '../items/trace-affirmation'
import { filesOnlyOn } from '../vault/services/file-merge'
import { CommitService } from './CommitService'
import { LifecycleService, isOutOfService } from './LifecycleService'
import { RevisionService } from './RevisionService'
import { ThreadCacheService } from './ThreadCacheService'
import { releaseBranchLocks } from './checkout-locks'
import { assertItemOfBranchDesign } from './design-boundary'
import { followDrafts } from './first-release'
import { lineFieldChange, lineKey, linesOf } from './item-structure'
import { describeUsers, usersOutside } from './item-users'
import { planLineMerge, sayTheSame } from './line-merge'
import { currentOnMain, mainVersions, trackedByMain } from './main-version'
import { contentOf, fieldsThatDiffer } from './version-content'
import type { TransactionClient } from '../db'
import type { commits } from '../db/schema'
import type { FieldChange } from './CommitService'
import type { ResolvedActionStates } from './LifecycleService'
import type { ItemLine } from './line-merge'
import type { VersionContent } from './version-content'
import type { FieldConflict } from '@cascadia/commons/services/types/conflicts'

type ItemRow = typeof items.$inferSelect
type Branch = Pick<
  typeof branches.$inferSelect,
  'id' | 'designId' | 'changeOrderItemId'
>

/** Rows per write, well under Postgres's 65,535 bind parameters. */
const WRITE_CHUNK = 1_000

/** An item a branch adds whose number is taken. */
export interface DuplicateOnMain {
  /** The branch's item. */
  copy: ItemRow
  /**
   * The item main has under that number; null when only an earlier revision,
   * or an item main no longer has, stands in the way.
   */
  onMain: ItemRow | null
  /** Both are usages of one definition. */
  sameDefinition: boolean
  /** What the branch's says and main's does not, when they are. */
  differences: Array<FieldConflict>
}

/** Whether a release simply uses main's item, with nothing to decide. */
export const usesMains = (
  duplicate: DuplicateOnMain,
): duplicate is DuplicateOnMain & { onMain: ItemRow } =>
  duplicate.onMain !== null &&
  duplicate.sameDefinition &&
  duplicate.differences.length === 0

/** Why a duplicate stops the release and what settles it, in one paragraph. */
export function duplicateReason(duplicate: DuplicateOnMain): string {
  const { copy, onMain, sameDefinition, differences } = duplicate
  if (usesMains(duplicate)) {
    return `Main already has ${copy.itemNumber}, and the release uses that one`
  }
  if (onMain && sameDefinition) {
    return `Main already has ${copy.itemNumber}, and it differs from the one this change order adds (${differences.map((d) => d.fieldName).join(', ')}). Use main's item, and edit that one if it needs a change`
  }
  // An item keeps the number it was created with
  const wayOut = copy.usageOf
    ? `add the part again with this design's suffix on its number`
    : 'create it again under another number'
  return (
    (onMain
      ? `Main already has an item with the number ${copy.itemNumber}`
      : `The number ${copy.itemNumber} was given out before in this design`) +
    `. Take this one out of the change order and ${wayOut}`
  )
}

// ----------------------------------------------------------------------------
// Finding them
// ----------------------------------------------------------------------------

/**
 * The items a branch adds whose number an item of the design has by now, each
 * compared with that item. A branch without one, which is nearly all of them,
 * costs three queries. The design is no part of the join: on a large branch
 * that was just filled, Postgres would pair each of its items with all of the
 * design's.
 */
export async function findDuplicatesOnMain(
  branch: Branch,
  tx?: TransactionClient,
): Promise<Array<DuplicateOnMain>> {
  const client = tx ?? db
  const added = (
    await client
      .select({
        id: items.id,
        masterId: items.masterId,
        itemNumber: items.itemNumber,
        itemType: items.itemType,
        designId: items.designId,
      })
      .from(branchItems)
      .innerJoin(items, eq(items.id, branchItems.currentItemId))
      .where(
        and(
          eq(branchItems.branchId, branch.id),
          eq(branchItems.changeType, 'added'),
        ),
      )
  ).filter((item) => item.designId === branch.designId)
  if (added.length === 0) return []
  const already = await onMainAlready(added, client)

  const numbered = new Map<
    string,
    Array<{ masterId: string; revision: string; itemType: string }>
  >()
  for (const { itemNumber, ...holder } of await client
    .select({
      itemNumber: items.itemNumber,
      itemType: items.itemType,
      masterId: items.masterId,
      revision: items.revision,
    })
    .from(items)
    .where(
      and(
        inArray(items.itemNumber, [
          ...new Set(added.map((item) => item.itemNumber)),
        ]),
        eq(items.designId, branch.designId),
        // Another branch's copy is not on main
        not(like(items.revision, '-_%')),
      ),
    )) {
    const sharing = numbered.get(itemNumber)
    if (sharing) sharing.push(holder)
    else numbered.set(itemNumber, [holder])
  }
  const taken = new Map(
    added.flatMap(({ id, masterId, itemNumber, itemType }) => {
      const ofNumber = (numbered.get(itemNumber) ?? []).filter(
        (holder) =>
          holder.itemType === itemType && holder.masterId !== masterId,
      )
      return ofNumber.length > 0 ? [[id, ofNumber] as const] : []
    }),
  )
  if (taken.size === 0) return already

  const holders = [
    ...new Set(
      [...taken.values()].flatMap((rows) => rows.map((row) => row.masterId)),
    ),
  ]
  const onMain = await mainVersions(branch.designId, holders, client)
  // One this branch deletes is off main with the same release
  const leaving = await client
    .select({ masterId: branchItems.itemMasterId })
    .from(branchItems)
    .where(
      and(
        eq(branchItems.branchId, branch.id),
        eq(branchItems.changeType, 'deleted'),
        inArray(branchItems.itemMasterId, holders),
      ),
    )
  for (const { masterId } of leaving) onMain.delete(masterId)

  const copies = await client
    .select()
    .from(items)
    .where(inArray(items.id, [...taken.keys()]))
    .orderBy(items.itemNumber, items.id)
  const definitions = await definitionMasters(
    [...copies, ...onMain.values()],
    client,
  )
  const overrides = await initialRevisions(branch, copies, client)

  const duplicates: Array<DuplicateOnMain> = []
  for (const copy of copies) {
    const ofNumber = taken.get(copy.id) ?? []
    const mains = [...new Set(ofNumber.map((row) => row.masterId))].flatMap(
      (masterId) => {
        const main = onMain.get(masterId)
        return main?.itemNumber === copy.itemNumber ? [main] : []
      },
    )
    const definition = definitions.get(copy.id)
    const same = mains.find(
      (main) => definition && definitions.get(main.id) === definition,
    )
    const main = same ?? mains.at(0) ?? null
    if (!main) {
      const revision =
        overrides.get(copy.masterId) ??
        RevisionService.getInitialRevision(
          await LifecycleService.getRevisionScheme(copy.itemType),
        )
      if (!ofNumber.some((row) => row.revision === revision)) continue
    }
    duplicates.push({
      copy,
      onMain: main,
      sameDefinition: same !== undefined,
      differences: [],
    })
  }

  await compare(branch, duplicates, overrides, tx)
  return [...already, ...duplicates]
}

/**
 * The rows a branch says it adds that main tracks by now. No service lets
 * another change order release a branch's own row any more, but an earlier
 * version did. Main has the item, so the branch has nothing to add.
 */
async function onMainAlready(
  added: Array<{ id: string }>,
  client: TransactionClient | typeof db,
): Promise<Array<DuplicateOnMain>> {
  const tracked = await trackedByMain(
    added.map((item) => item.id),
    client,
  )
  if (tracked.size === 0) return []
  const rows = await client
    .select()
    .from(items)
    .where(inArray(items.id, [...tracked]))
    .orderBy(items.itemNumber, items.id)
  return rows.map((row) => ({
    copy: row,
    onMain: row,
    sameDefinition: true,
    differences: [],
  }))
}

/**
 * The definition each usage stands for, by the usage's id: its master, so that
 * two usages of different revisions of one definition are usages of the same.
 */
async function definitionMasters(
  usages: Array<ItemRow>,
  client: TransactionClient | typeof db,
): Promise<Map<string, string>> {
  const ids = [...new Set(usages.flatMap((usage) => usage.usageOf ?? []))]
  if (ids.length === 0) return new Map()
  const masters = new Map(
    (
      await client
        .select({ id: items.id, masterId: items.masterId })
        .from(items)
        .where(inArray(items.id, ids))
    ).map((row) => [row.id, row.masterId]),
  )
  return new Map(
    usages.flatMap(({ id, usageOf }) =>
      // `usage_of` is no foreign key: the definition may be gone, and two
      // usages of it are usages of one definition all the same
      usageOf ? [[id, masters.get(usageOf) ?? usageOf] as const] : [],
    ),
  )
}

/** The revisions approved for a first release, by master. */
async function initialRevisions(
  branch: Branch,
  copies: Array<ItemRow>,
  client: TransactionClient | typeof db,
): Promise<Map<string, string>> {
  if (!branch.changeOrderItemId) return new Map()
  const rows = await client
    .select({
      masterId: changeOrderAffectedItems.affectedItemMasterId,
      revision: changeOrderAffectedItems.initialRevisionOverride,
    })
    .from(changeOrderAffectedItems)
    .where(
      and(
        eq(changeOrderAffectedItems.changeOrderId, branch.changeOrderItemId),
        eq(changeOrderAffectedItems.changeAction, 'release'),
        isNotNull(changeOrderAffectedItems.initialRevisionOverride),
        inArray(
          changeOrderAffectedItems.affectedItemMasterId,
          copies.map((copy) => copy.masterId),
        ),
      ),
    )
  return new Map(rows.map((row) => [row.masterId!, row.revision!]))
}

/**
 * Fill in what each copy says that main's item does not.
 *
 * Their lines are compared with the pairs themselves taken as one item, so an
 * assembly both orders brought in with everything beneath it pairs as a whole.
 */
async function compare(
  branch: Branch,
  duplicates: Array<DuplicateOnMain>,
  overrides: Map<string, string>,
  tx: TransactionClient | undefined,
): Promise<void> {
  const client = tx ?? db
  const pairs = duplicates.flatMap(
    ({ copy, onMain, sameDefinition, differences }) =>
      onMain && sameDefinition ? [{ copy, main: onMain, differences }] : [],
  )
  if (pairs.length === 0) return

  const rows = pairs.flatMap(({ copy, main }) => [copy, main])
  const content = await contentOf(rows, client)
  const definitionRevisions = new Map(
    (
      await client
        .select({ id: items.id, revision: items.revision })
        .from(items)
        .where(
          inArray(
            items.id,
            rows.flatMap((row) => row.usageOf ?? []),
          ),
        )
    ).map((row) => [row.id, row.revision]),
  )
  const files = await filesOf(
    rows.map((row) => row.id),
    branch.id,
    client,
  )
  const pairedMaster = new Map(
    pairs.map(({ copy, main }) => [copy.masterId, main.masterId]),
  )
  const asOnMain = (line: ItemLine): ItemLine => {
    const targetMasterId = pairedMaster.get(line.targetMasterId)
    return targetMasterId
      ? { ...line, targetMasterId, key: lineKey(targetMasterId, line.row) }
      : line
  }
  const lines = await linesOf(
    rows.map((row) => row.id),
    tx,
  )
  const outsideStructure = await neitherTopLevelNorNested(
    branch.designId,
    pairs.filter(({ copy }) => copy.inDesignStructure).map(({ main }) => main),
    client,
  )
  const namedTwice = await parentsNamingBoth(pairs, asOnMain, tx)

  for (const { copy, main, differences } of pairs) {
    const say = (fieldName: string, ourValue: unknown, theirValue: unknown) =>
      differences.push({ fieldName, baseValue: null, ourValue, theirValue })
    const [ours, theirs] = [copy.id, main.id].map(
      (id) => content.get(id) ?? {},
    ) as [VersionContent, VersionContent]

    for (const field of fieldsThatDiffer(ours, theirs)) {
      if (field === 'inDesignStructure') {
        if (outsideStructure.has(main.id)) say(field, true, false)
      } else if (field === 'usageOf') {
        const [one, other] = [copy, main].map(
          (row) => definitionRevisions.get(row.usageOf ?? '') ?? null,
        )
        say('definition revision', one, other)
      } else say(field, ours[field] ?? null, theirs[field] ?? null)
    }
    const revision = overrides.get(copy.masterId)
    if (
      revision &&
      revision !== main.revision &&
      !RevisionService.isWorkingRevision(main.revision)
    ) {
      say('revision', revision, main.revision)
    }
    if (
      isOutOfService(
        main.state,
        await LifecycleService.resolveActionStates(main.itemType),
      )
    ) {
      say('state', copy.state, main.state)
    }

    const copyLines = (lines.get(copy.id) ?? []).map(asOnMain)
    for (const change of planLineMerge({
      base: copyLines,
      ours: copyLines,
      theirs: lines.get(main.id) ?? [],
    })) {
      const { fieldName, lineItemMasterId, ourValue, theirValue } =
        change.display
      differences.push({
        fieldName,
        lineItemMasterId,
        baseValue: null,
        ourValue,
        theirValue: change.theirs.length > 0 ? theirValue : null,
      })
    }
    differences.push(
      ...filesOnlyOn(files.get(copy.id) ?? [], files.get(main.id) ?? []),
    )
    for (const parent of namedTwice.get(copy.id) ?? []) {
      say(`Lines of ${parent}`, "this item and main's", null)
    }
  }
}

/** The files a reader of the branch sees on each of these versions. */
async function filesOf(
  itemIds: Array<string>,
  branchId: string,
  client: TransactionClient | typeof db,
): Promise<Map<string, Array<typeof vaultFiles.$inferSelect>>> {
  const rows = await client
    .select({ file: vaultFiles, branchType: branches.branchType })
    .from(vaultFiles)
    .leftJoin(branches, eq(vaultFiles.branchId, branches.id))
    .where(
      and(inArray(vaultFiles.itemId, itemIds), isNull(vaultFiles.deletedAt)),
    )
  const files = new Map<string, Array<typeof vaultFiles.$inferSelect>>()
  for (const { file, branchType } of rows) {
    if (
      file.itemId &&
      (file.branchId === null ||
        file.branchId === branchId ||
        branchType === BRANCH_TYPES.main)
    ) {
      files.set(file.itemId, [...(files.get(file.itemId) ?? []), file])
    }
  }
  return files
}

/**
 * Which of these items of main stand nowhere in the design's structure:
 * neither at its top level nor beneath another item of it. A copy brought in
 * at the top level says more than such an item does. One beneath an assembly
 * is in the structure already, and only the assembly's place differs.
 */
async function neitherTopLevelNorNested(
  designId: string,
  mains: Array<ItemRow>,
  client: TransactionClient | typeof db,
): Promise<Set<string>> {
  const outside = new Map(
    mains
      .filter((main) => !main.inDesignStructure)
      .map((main) => [main.masterId, main.id]),
  )
  if (outside.size === 0) return new Set()
  const child = alias(items, 'nested_child')
  const nested = await client
    .selectDistinct({ masterId: child.masterId })
    .from(itemRelationships)
    .innerJoin(child, eq(child.id, itemRelationships.targetId))
    .innerJoin(items, eq(items.id, itemRelationships.sourceId))
    .where(
      and(
        eq(itemRelationships.relationshipType, 'BOM'),
        inArray(child.masterId, [...outside.keys()]),
        eq(items.designId, designId),
        notDeleted(),
        currentOnMain(client),
      ),
    )
  for (const { masterId } of nested) outside.delete(masterId)
  return new Set(outside.values())
}

/**
 * The items with a line to a copy and the same line to main's item, saying
 * something else, by the copy's id. The two would become one line, and which
 * of them it is has to be said by somebody.
 */
async function parentsNamingBoth(
  pairs: Array<{ copy: ItemRow }>,
  asOnMain: (line: ItemLine) => ItemLine,
  tx: TransactionClient | undefined,
): Promise<Map<string, Array<string>>> {
  const copies = new Set(pairs.map(({ copy }) => copy.id))
  const parents = await (tx ?? db)
    .selectDistinct({ id: items.id, itemNumber: items.itemNumber })
    .from(itemRelationships)
    .innerJoin(items, eq(items.id, itemRelationships.sourceId))
    .where(inArray(itemRelationships.targetId, [...copies]))
  const others = parents.filter((parent) => !copies.has(parent.id))
  const lines = await linesOf(
    others.map((parent) => parent.id),
    tx,
  )
  const found = new Map<string, Array<string>>()
  for (const { id, itemNumber } of others) {
    const ofParent = lines.get(id) ?? []
    for (const line of ofParent) {
      if (!copies.has(line.row.targetId)) continue
      const asMains = asOnMain(line)
      const contradicted = ofParent.some(
        (other) =>
          other !== line &&
          other.key === asMains.key &&
          !sayTheSame(other, asMains),
      )
      if (!contradicted) continue
      const { targetId } = line.row
      found.set(targetId, [...(found.get(targetId) ?? []), itemNumber])
    }
  }
  return found
}

/**
 * Main's usage of the definition a copy is a usage of, under whatever number;
 * null when main has none, or the branch deletes it.
 */
async function mainsUsageOf(
  copy: ItemRow,
  branch: Pick<Branch, 'id' | 'designId'>,
  tx: TransactionClient,
): Promise<ItemRow | null> {
  const definition = (await definitionMasters([copy], tx)).get(copy.id)
  if (!definition) return null
  const versions = alias(items, 'definition_version')
  const usages = await tx
    .selectDistinct({ masterId: items.masterId })
    .from(items)
    .innerJoin(versions, eq(versions.id, items.usageOf))
    .where(
      and(
        eq(versions.masterId, definition),
        eq(items.designId, branch.designId),
        ne(items.masterId, copy.masterId),
        notDeleted(),
      ),
    )
  const onMain = await mainVersions(
    branch.designId,
    usages.map((usage) => usage.masterId),
    tx,
  )
  if (onMain.size === 0) return null
  const leaving = await tx
    .select({ masterId: branchItems.itemMasterId })
    .from(branchItems)
    .where(
      and(
        eq(branchItems.branchId, branch.id),
        eq(branchItems.changeType, 'deleted'),
        inArray(branchItems.itemMasterId, [...onMain.keys()]),
      ),
    )
  for (const { masterId } of leaving) onMain.delete(masterId)
  const mains = [...onMain.values()]
  return (
    mains.find((main) => main.itemNumber === copy.itemNumber) ??
    mains.at(0) ??
    null
  )
}

// ----------------------------------------------------------------------------
// Taking them off the branch
// ----------------------------------------------------------------------------

/** A copy that leaves its branch, and the item of main that stands in for it. */
interface RetiredCopy {
  copy: ItemRow
  main: ItemRow | null
}

/** What a commit records: a copy that went, or an item whose lines changed. */
interface RecordedChange {
  itemId: string
  changeType: 'modified' | 'deleted'
  fieldChanges?: Array<FieldChange>
}

/**
 * Take items a branch added off it again. The one place that does it, so that
 * no line is ever left naming an item that is gone: it names main's item
 * instead, or goes with the copy when main has none.
 *
 * The copy itself is marked deleted and not removed, because the commits of
 * the branch show it. The caller records the changes returned in a commit, and
 * settles the change order's list.
 *
 * A row main tracks is not the branch's to take away, whatever the branch says
 * about it: the branch lets go of it, and nothing else changes.
 *
 * `cause` is who does it. A person may not change an item somebody else has
 * checked out, and what they put in the copy's place can say something else: a
 * claim checked against the copy then stays with it, and reads as suspect. A
 * release checks everything in, and has found the two to say the same.
 */
async function retireCopies(args: {
  branch: Pick<Branch, 'id' | 'designId'>
  copies: Array<RetiredCopy>
  cause: 'release' | 'person'
  userId: string
  tx: TransactionClient
}): Promise<Array<RecordedChange>> {
  const { branch, cause, userId, tx } = args
  if (args.copies.length === 0) return []
  const masterIds = args.copies.map(({ copy }) => copy.masterId)
  const mainsOwn = await trackedByMain(
    args.copies.map(({ copy }) => copy.id),
    tx,
  )
  const copies = args.copies.filter(({ copy }) => !mainsOwn.has(copy.id))
  const byCopyId = new Map(copies.map((entry) => [entry.copy.id, entry]))

  const naming = (
    await tx
      .select()
      .from(itemRelationships)
      .where(inArray(itemRelationships.targetId, [...byCopyId.keys()]))
      .orderBy(itemRelationships.id)
      .for('update')
  ).filter((line) => !byCopyId.has(line.sourceId))
  const sourceIds = [...new Set(naming.map((line) => line.sourceId))]
  const parents = await itemsHeldBy(branch.id, sourceIds, tx)
  if (cause === 'person') {
    for (const { itemNumber, checkedOutBy } of parents.values()) {
      if (checkedOutBy && checkedOutBy !== userId) {
        throw new ResourceLockedError(
          itemNumber,
          'it has a line to this item and is checked out by another user',
        )
      }
    }
  }

  const linesByParent = await linesOf(sourceIds, tx)
  const moved: Array<{ from: ItemLine; to: ItemLine }> = []
  const dropped: Array<ItemLine> = []
  for (const row of naming) {
    const { copy, main } = byCopyId.get(row.targetId)!
    const parent = parents.get(row.sourceId)
    const from: ItemLine = {
      row,
      key: lineKey(copy.masterId, row),
      targetMasterId: copy.masterId,
      targetNumber: copy.itemNumber,
    }
    if (!main) {
      // What another branch says is not this one's to remove
      if (parent) dropped.push(from)
      continue
    }
    const key = lineKey(main.masterId, row)
    const mains = linesByParent
      .get(row.sourceId)
      ?.find((other) => other.row.id !== row.id && other.key === key)
    if (mains) {
      // Whoever puts main's item in the copy's place has chosen main's line
      // with it. A release chooses nothing: `findDuplicatesOnMain` has found
      // the two to say the same.
      if (cause === 'release' && parent && !sayTheSame(mains, { ...from, key }))
        throw new ConflictError(
          `${parent.itemNumber} has two lines to ${main.itemNumber} that say different things. Remove one of them first`,
        )
      dropped.push(from)
      continue
    }
    const metadata =
      cause === 'release'
        ? carryAffirmation(row.metadata, {
            fromSourceId: row.sourceId,
            toSourceId: row.sourceId,
            resolveTarget: (id) => (id === copy.id ? main.id : id),
          })
        : row.metadata
    moved.push({
      from,
      to: {
        row: { ...row, targetId: main.id, metadata },
        key,
        targetMasterId: main.masterId,
        targetNumber: main.itemNumber,
      },
    })
  }

  const now = new Date()
  for (let i = 0; i < moved.length; i += WRITE_CHUNK) {
    // One statement for many rows: every one of them is there, and locked
    await tx
      .insert(itemRelationships)
      .values(moved.slice(i, i + WRITE_CHUNK).map(({ to }) => to.row))
      .onConflictDoUpdate({
        target: itemRelationships.id,
        set: {
          targetId: sql`excluded.target_id`,
          metadata: sql`excluded.metadata`,
          modifiedAt: now,
          modifiedBy: userId,
        },
      })
  }
  if (dropped.length > 0) {
    await tx.delete(itemRelationships).where(
      inArray(
        itemRelationships.id,
        dropped.map((line) => line.row.id),
      ),
    )
  }
  const removed = [...moved.map(({ from }) => from), ...dropped]
  const added = moved.map(({ to }) => to)
  for (const [effect, lines] of [
    ['unlink', removed],
    ['link', added],
  ] as const) {
    for (const { row, targetMasterId } of lines) {
      await runRelationshipEffects(tx, row.relationshipType, {
        cause: effect,
        actorId: userId,
        sourceId: row.sourceId,
        targetMasterIds: [targetMasterId],
      })
    }
  }
  const byUser = ({ row }: ItemLine) => ({ edge: row, actorId: userId })
  await publishStructureEdges(tx, RELATIONSHIP_REMOVED, removed.map(byUser))
  await publishStructureEdges(tx, RELATIONSHIP_ADDED, added.map(byUser))
  // Whatever else names the copy, an issue or a work order, goes with the lines
  await followDrafts(tx, {
    successors: new Map(
      copies.flatMap(({ copy, main }) => (main ? [[copy.id, main.id]] : [])),
    ),
    userId,
  })

  await releaseBranchLocks(
    tx,
    {
      branchId: branch.id,
      designId: branch.designId,
      itemMasterIds: masterIds,
    },
    'checkout_cancelled',
  )
  await tx
    .delete(branchItems)
    .where(
      and(
        eq(branchItems.branchId, branch.id),
        inArray(branchItems.itemMasterId, masterIds),
      ),
    )
  // The end of a master that was born on this branch, for whoever was told of
  // its birth: a draft created and discarded on one branch would otherwise stay
  // in every consumer's projection for good
  for (const { copy } of copies) {
    await publishDomainEvent(tx, ITEM_DELETED, {
      actorId: userId,
      subject: { id: copy.id, masterId: copy.masterId },
      context: { designId: copy.designId ?? undefined, branchId: branch.id },
      payload: {
        itemId: copy.id,
        masterId: copy.masterId,
        itemType: copy.itemType,
        itemNumber: copy.itemNumber,
        name: copy.name,
        designId: copy.designId,
        revision: copy.revision,
        state: copy.state,
      },
    })
  }
  // Marked and not removed: `itemVersions.itemId` cascades, so the commits of
  // the branch would lose the item. Not left as it is either: a search reads
  // `items` directly, and would go on finding a draft no branch holds. Its
  // state stays, since nothing released is being retired.
  await tx
    .update(items)
    .set({
      isCurrent: false,
      isDeleted: true,
      deletedAt: now,
      deletedBy: userId,
    })
    .where(inArray(items.id, [...byCopyId.keys()]))

  ThreadCacheService.invalidateForItemsSoon([
    ...sourceIds,
    ...copies.flatMap(({ copy, main }) => [
      copy.id,
      ...(main ? [main.id] : []),
    ]),
  ])

  return [
    ...copies.map(({ copy }) => ({
      itemId: copy.id,
      changeType: 'deleted' as const,
    })),
    ...[...parents.keys()].map((itemId) => ({
      itemId,
      changeType: 'modified' as const,
      fieldChanges: [
        ...removed
          .filter((line) => line.row.sourceId === itemId)
          .map((line) => lineFieldChange('removed', line)),
        ...added
          .filter((line) => line.row.sourceId === itemId)
          .map((line) => lineFieldChange('added', line)),
      ],
    })),
  ]
}

/** Which of these versions a branch works with, and who has them checked out. */
async function itemsHeldBy(
  branchId: string,
  itemIds: Array<string>,
  tx: TransactionClient,
): Promise<Map<string, { itemNumber: string; checkedOutBy: string | null }>> {
  if (itemIds.length === 0) return new Map()
  const rows = await tx
    .select({
      id: items.id,
      itemNumber: items.itemNumber,
      checkedOutBy: branchItems.checkedOutBy,
    })
    .from(branchItems)
    .innerJoin(items, eq(items.id, branchItems.currentItemId))
    .where(
      and(
        eq(branchItems.branchId, branchId),
        inArray(branchItems.currentItemId, itemIds),
      ),
    )
  return new Map(rows.map(({ id, ...held }) => [id, held]))
}

/**
 * Put main's item in the place of each copy, on the branch and in the change
 * order's list.
 */
async function replaceWithMains(args: {
  branch: Branch
  duplicates: Array<{ copy: ItemRow; onMain: ItemRow }>
  cause: 'release' | 'person'
  userId: string
  tx: TransactionClient
}): Promise<Array<RecordedChange>> {
  const { branch, duplicates, cause, userId, tx } = args
  const changes = await retireCopies({
    branch,
    copies: duplicates.map(({ copy, onMain }) => ({ copy, main: onMain })),
    cause,
    userId,
    tx,
  })
  // The list has main's own row already
  const others = duplicates.filter(({ copy, onMain }) => copy.id !== onMain.id)
  if (branch.changeOrderItemId && others.length > 0) {
    await listMains(branch.changeOrderItemId, others, tx)
  }
  return changes
}

/** Whether main's item is released already, or a release can release it. */
export const releaseActsOn = (
  onMain: Pick<ItemRow, 'state'>,
  states: ResolvedActionStates,
): boolean =>
  states.releaseState !== null &&
  [states.releaseState, states.releasableFrom].includes(onMain.state)

/**
 * List main's item in a change order where it listed the copy. The release
 * then finds it released already, or releases it when main holds a draft.
 *
 * The row goes when the list has main's item already, or when the action can
 * do nothing with it, which would stop the release over an item the change
 * order no longer changes.
 */
async function listMains(
  changeOrderId: string,
  duplicates: Array<{ copy: ItemRow; onMain: ItemRow }>,
  tx: TransactionClient,
): Promise<void> {
  const listed = await tx
    .select()
    .from(changeOrderAffectedItems)
    .where(
      and(
        eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
        inArray(
          changeOrderAffectedItems.affectedItemMasterId,
          duplicates.flatMap(({ copy, onMain }) => [
            copy.masterId,
            onMain.masterId,
          ]),
        ),
      ),
    )
    .for('update')
  const byMaster = new Map(listed.map((row) => [row.affectedItemMasterId, row]))

  const renamed: Array<typeof changeOrderAffectedItems.$inferSelect> = []
  const superfluous: Array<string> = []
  for (const { copy, onMain } of duplicates) {
    const row = byMaster.get(copy.masterId)
    if (!row) continue
    const states = await LifecycleService.resolveActionStates(onMain.itemType)
    if (
      row.changeAction !== 'release' ||
      !releaseActsOn(onMain, states) ||
      byMaster.has(onMain.masterId)
    ) {
      superfluous.push(row.id)
      continue
    }
    const unreleased = RevisionService.isWorkingRevision(onMain.revision)
    renamed.push({
      ...row,
      affectedItemId: onMain.id,
      affectedItemMasterId: onMain.masterId,
      currentState: onMain.state,
      currentRevision: onMain.revision,
      targetState: states.releaseState,
      targetRevision: unreleased ? row.targetRevision : onMain.revision,
      initialRevisionOverride: unreleased ? row.initialRevisionOverride : null,
    })
  }

  if (superfluous.length > 0) {
    await tx
      .delete(changeOrderAffectedItems)
      .where(inArray(changeOrderAffectedItems.id, superfluous))
  }
  for (let i = 0; i < renamed.length; i += WRITE_CHUNK) {
    await tx
      .insert(changeOrderAffectedItems)
      .values(renamed.slice(i, i + WRITE_CHUNK))
      .onConflictDoUpdate({
        target: changeOrderAffectedItems.id,
        set: {
          affectedItemId: sql`excluded.affected_item_id`,
          affectedItemMasterId: sql`excluded.affected_item_master_id`,
          currentState: sql`excluded.current_state`,
          currentRevision: sql`excluded.current_revision`,
          targetState: sql`excluded.target_state`,
          targetRevision: sql`excluded.target_revision`,
          initialRevisionOverride: sql`excluded.initial_revision_override`,
        },
      })
  }
}

// ----------------------------------------------------------------------------
// Who takes them off
// ----------------------------------------------------------------------------

/**
 * The first thing a release does with the items its branch adds, in its own
 * transaction: use main's item for every copy that says the same, and stop for
 * any other. Answers the masters of the copies that are gone, which the
 * release does not publish.
 */
export async function useMainsOnRelease(
  branch: Branch,
  userId: string,
  tx: TransactionClient,
): Promise<Set<string>> {
  const found = await findDuplicatesOnMain(branch, tx)
  const undecided = found.filter((duplicate) => !usesMains(duplicate))
  if (undecided.length > 0) {
    throw new MergeConflictError(
      `Cannot merge: ${undecided.map(duplicateReason).join('. ')}`,
      {
        changeOrderId: branch.changeOrderItemId ?? undefined,
        branchId: branch.id,
        conflicts: undecided.map(({ copy }) => ({
          itemId: copy.masterId,
          itemNumber: copy.itemNumber,
        })),
      },
    )
  }
  const duplicates = found.filter(usesMains)
  await replaceWithMains({ branch, duplicates, cause: 'release', userId, tx })
  return new Set(duplicates.map(({ copy }) => copy.masterId))
}

/** The one duplicate of an item the branch adds, for an answer that names it. */
export async function duplicateOf(
  branch: Branch,
  itemMasterId: string,
  tx?: TransactionClient,
): Promise<DuplicateOnMain> {
  const duplicate = (await findDuplicatesOnMain(branch, tx)).find(
    ({ copy }) => copy.masterId === itemMasterId,
  )
  if (!duplicate) {
    throw new ValidationError(
      'Main has no other item that could take the place of this one',
    )
  }
  return duplicate
}

/**
 * Settle one duplicate the way `keep_theirs` asks: main's item takes the
 * copy's place, whatever the copy says.
 */
export async function settleWithMains(
  branchId: string,
  itemMasterId: string,
  userId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const branch = (
      await tx.select().from(branches).where(eq(branches.id, branchId))
    ).at(0)
    const held = (
      await tx
        .select({ checkedOutBy: branchItems.checkedOutBy })
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, itemMasterId),
          ),
        )
        .for('update')
    ).at(0)
    if (!branch || !held) throw new NotFoundError('Item', itemMasterId)
    if (held.checkedOutBy && held.checkedOutBy !== userId) {
      throw new ResourceLockedError('Item', 'checked out by another user')
    }

    const duplicate = await duplicateOf(branch, itemMasterId, tx)
    const { copy, onMain, sameDefinition } = duplicate
    if (!onMain || !sameDefinition) {
      throw new ValidationError(duplicateReason(duplicate))
    }
    const changes = await replaceWithMains({
      branch,
      duplicates: [{ copy, onMain }],
      cause: 'person',
      userId,
      tx,
    })
    await CommitService.create(
      {
        branchId,
        message: `Used main's ${onMain.itemNumber}`,
        itemChanges: changes,
      },
      userId,
      tx,
    )
  })
}

/**
 * Refuse to discard an item that something outside the branch has a line to:
 * the line would be left naming an item that is gone. An earlier revision is
 * no obstacle: nobody could take its line out, and the row it names is kept.
 * Users in the branch's own design are named, the rest are counted, since a
 * caller's access cannot be asked for inside their transaction.
 */
async function assertUnusedOutside(
  item: ItemRow,
  branch: Pick<Branch, 'id' | 'designId'>,
  tx: TransactionClient,
): Promise<void> {
  const users = (await usersOutside(branch.id, [item.id], tx)).filter(
    (user) => user.isCurrent || RevisionService.isBranchRevision(user.revision),
  )
  if (users.length === 0) return
  const used = describeUsers(
    users,
    (user) => user.designId === branch.designId,
    'outside its design',
  )
  throw new ValidationError(
    `${item.itemNumber} cannot be discarded: outside this branch it is used by ${used}. Take it out there first.`,
  )
}

/**
 * Discard an item a branch added, in the caller's transaction. Lines that name
 * it name main's usage of the same definition from now on. When main has none,
 * the branch's own go with it, and it stays while anybody else has one.
 */
export async function discardAdded(args: {
  branch: Pick<Branch, 'id' | 'designId'>
  itemId: string
  message?: string
  userId: string
  tx: TransactionClient
}): Promise<typeof commits.$inferSelect> {
  const { branch, itemId, message, userId, tx } = args
  const copy = (await tx.select().from(items).where(eq(items.id, itemId))).at(0)
  if (!copy) throw new NotFoundError('Item', itemId)
  assertItemOfBranchDesign(branch, copy.designId)
  const main = await mainsUsageOf(copy, branch, tx)
  if (!main && (await trackedByMain([copy.id], tx)).size === 0) {
    await assertUnusedOutside(copy, branch, tx)
  }
  const changes = await retireCopies({
    branch,
    copies: [{ copy, main }],
    cause: 'person',
    userId,
    tx,
  })
  return CommitService.create(
    {
      branchId: branch.id,
      message: message ?? `Discarded ${copy.itemNumber}`,
      itemChanges: changes,
    },
    userId,
    tx,
  )
}
