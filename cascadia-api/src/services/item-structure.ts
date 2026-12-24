// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * An item's structure, as conflict detection, the rebase and the release read
 * it.
 *
 * The `items` row is not the item: a line added, changed or removed alters no
 * column on it. Whoever compares two versions of an item, or merges them, has
 * to load their lines, and does it here, so that all of them mean the same by
 * "the structure changed". What a line is and how two versions of one compare
 * is `line-merge.ts`; this file is the database around it.
 */

import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { catalogEntry } from '@cascadia/commons/items/relationships/catalog'
import { userMetadataOf } from '@cascadia/commons/items/relationships/metadata'
import { normalizeReferenceDesignator } from '@cascadia/commons/types/bom'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { branchItems, itemRelationships, items, parts } from '../db/schema'
import { ConflictError, ValidationError } from '../errors'
import { RELATIONSHIP_ADDED, RELATIONSHIP_REMOVED } from '../events'
import { runRelationshipEffects } from '../items/relationship-effects'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { publishStructureEdges } from '../items/structure-events'
import { carryAffirmation } from '../items/trace-affirmation'
import { VariantService } from './VariantService'
import { childOf, grouped, lineMergeActions, planLineMerge } from './line-merge'
import { currentOnMain } from './main-version'
import { changesInPlace } from './version-taken'
import type { TransactionClient } from '../db'
import type { FieldChange } from './CommitService'
import type {
  ItemLine,
  LineChange,
  LineMergeSide,
  RelationshipRow,
} from './line-merge'
import type { ChangesInPlace } from './version-taken'

/** Lines per statement: some 25 values each, under Postgres's 65,535. */
const LINES_PER_WRITE = 1000

/**
 * An edge's identity, with the version rows at its two ends left out: which
 * line of its assembly it is, whichever version of the child it names.
 */
export function lineKey(
  targetMasterId: string,
  line: Omit<
    Parameters<typeof ItemRelationshipService.edgeKey>[0],
    'sourceId' | 'targetId'
  >,
): string {
  return ItemRelationshipService.edgeKey({
    ...line,
    sourceId: '',
    targetId: targetMasterId,
  })
}

/** The relationship lines of each item version asked for. */
export async function linesOf(
  itemIds: Array<string>,
  tx?: TransactionClient,
): Promise<Map<string, Array<ItemLine>>> {
  const lines = new Map<string, Array<ItemLine>>(itemIds.map((id) => [id, []]))
  if (lines.size === 0) return lines

  const rows = await (tx ?? db)
    .select({
      row: itemRelationships,
      targetMasterId: items.masterId,
      targetNumber: items.itemNumber,
    })
    .from(itemRelationships)
    .innerJoin(items, eq(itemRelationships.targetId, items.id))
    .where(inArray(itemRelationships.sourceId, [...lines.keys()]))
  for (const { row, targetMasterId, targetNumber } of rows) {
    lines.get(row.sourceId)?.push({
      row,
      key: lineKey(targetMasterId, row),
      targetMasterId,
      targetNumber,
    })
  }
  return lines
}

/**
 * A branch's lines as they compare with main's. A part both brought in from
 * the same definition under one number is two items until the release settles
 * it (`duplicate-usages.ts`), and it is one child: a line to the branch's copy
 * reads here as the line to main's item it stands beside.
 */
async function besideMains(
  branchId: string,
  ours: Array<ItemLine>,
  theirs: Array<ItemLine>,
  tx?: TransactionClient,
): Promise<Array<ItemLine>> {
  const notIn = (lines: Array<ItemLine>, others: Array<ItemLine>) => {
    const known = new Set(others.map((line) => line.targetMasterId))
    return lines.filter((line) => !known.has(line.targetMasterId))
  }
  const oursAlone = notIn(ours, theirs)
  const theirsAlone = notIn(theirs, ours)
  if (oursAlone.length === 0 || theirsAlone.length === 0) return ours

  const definition = alias(items, 'definition')
  const usages = await (tx ?? db)
    .select({
      masterId: items.masterId,
      itemNumber: items.itemNumber,
      itemType: items.itemType,
      // No foreign key: the definition may be gone, and stays the same one
      definition: sql<string>`coalesce(${definition.masterId}, ${items.usageOf})`,
      branchItemId: branchItems.id,
    })
    .from(items)
    .leftJoin(definition, eq(definition.id, items.usageOf))
    .leftJoin(
      branchItems,
      and(
        eq(branchItems.branchId, branchId),
        eq(branchItems.currentItemId, items.id),
        eq(branchItems.changeType, 'added'),
      ),
    )
    .where(
      and(
        inArray(
          items.id,
          [...oursAlone, ...theirsAlone].map((line) => line.row.targetId),
        ),
        isNotNull(items.usageOf),
      ),
    )
  const nameOf = (usage: (typeof usages)[number]) =>
    [usage.definition, usage.itemType, usage.itemNumber].join('\u0000')
  // Only what main's version has: the branch may keep a line to main's item
  // that main has dropped, beside the one to its own copy
  const onMain = new Set(theirsAlone.map((line) => line.targetMasterId))
  const mains = new Map(
    usages
      .filter((usage) => onMain.has(usage.masterId))
      .map((usage) => [nameOf(usage), usage.masterId]),
  )
  const mainsOf = new Map(
    usages
      .filter((usage) => usage.branchItemId !== null)
      .map((copy) => [copy.masterId, mains.get(nameOf(copy))]),
  )
  return ours.map((line) => {
    const targetMasterId = mainsOf.get(line.targetMasterId)
    return targetMasterId
      ? { ...line, targetMasterId, key: lineKey(targetMasterId, line.row) }
      : line
  })
}

/**
 * What a branch's working copy has to take in because main released other
 * lines meanwhile; empty when there is nothing. Conflict detection and the
 * release ask, `mergeLinesFromMain` acts.
 */
export async function planLinesFromMain(args: {
  baseItemId: string | null
  /** The branch's version: its working copy, or still main's own row. */
  ourItemId: string
  theirItemId: string
  branchId: string
  tx?: TransactionClient
}): Promise<Array<LineChange>> {
  const { baseItemId, ourItemId, theirItemId, branchId, tx } = args
  const lines = await linesOf(
    [...(baseItemId ? [baseItemId] : []), ourItemId, theirItemId],
    tx,
  )
  const ours = lines.get(ourItemId) ?? []
  const theirs = lines.get(theirItemId) ?? []
  return planLineMerge({
    base: baseItemId
      ? linesAsTaken(
          lines.get(baseItemId) ?? [],
          ours,
          await changesInPlace(baseItemId, ourItemId, tx),
        )
      : [],
    ours: await besideMains(branchId, ours, theirs, tx),
    theirs,
  })
}

const LINE_CHANGED: Record<string, keyof RelationshipRow> = {
  bom_quantity_changed: 'quantity',
  bom_target_execution_changed: 'targetMakeCode',
  bom_refdes_changed: 'referenceDesignator',
  bom_findnumber_changed: 'findNumber',
  bom_metadata_changed: 'metadata',
  bom_option_changed: 'option',
}

/** One attribute of a line, as the row and a record of it both can say it. */
function lineValue(attribute: string, value: unknown): string {
  return JSON.stringify(
    value == null
      ? null
      : attribute === 'quantity'
        ? Number(value)
        : attribute === 'referenceDesignator'
          ? normalizeReferenceDesignator(String(value))
          : attribute === 'metadata'
            ? userMetadataOf(value)
            : value,
  )
}

/**
 * The lines of main's row when a branch took its copy: those it has now, with
 * what the history records about them since undone.
 *
 * A record names the child by its number and says only some of the line. The
 * rest is taken from the line it can only be about; where there is none, the
 * child's lines count as what the copy has, so that main's read as changed.
 */
export function linesAsTaken(
  now: Array<ItemLine>,
  ours: Array<ItemLine>,
  since: ChangesInPlace | null,
): Array<ItemLine> {
  let lines = [...now]
  const unclear = new Set<string>()
  const withValues = (line: ItemLine, values: Partial<RelationshipRow>) => {
    const row = { ...line.row, ...values }
    return { ...line, row, key: lineKey(line.targetMasterId, row) }
  }

  for (const change of since?.recorded ?? []) {
    if (change.fieldCategory !== 'relationship') continue
    const type = change.fieldPath?.replace(/^relationships\./, '')
    const said = (change.newValue ?? change.oldValue) as Record<string, unknown>
    const ofChild = (line: ItemLine) =>
      line.row.relationshipType === type &&
      (line.row.targetId === said.targetId ||
        line.targetNumber === said.targetItemNumber)
    const fits = (line: ItemLine) =>
      ofChild(line) &&
      Object.entries(said).every(
        ([attribute, value]) =>
          attribute === 'targetId' ||
          attribute === 'targetItemNumber' ||
          lineValue(attribute, value) ===
            lineValue(attribute, line.row[attribute as keyof RelationshipRow]),
      )

    const alike = [...lines, ...ours].find(ofChild)
    // Neither side has the child any more, so there is nothing to compare
    if (!alike) continue
    if (change.fieldName.endsWith('_removed')) {
      const {
        targetId: _targetId,
        targetItemNumber: _number,
        ...values
      } = said as Partial<RelationshipRow> & { targetItemNumber?: string }
      lines.push(ours.find(fits) ?? withValues(alike, values))
      continue
    }
    const line = lines.find(fits)
    if (!line) {
      unclear.add(childOf(alike))
      continue
    }
    lines = lines.filter((other) => other !== line)
    const attribute = LINE_CHANGED[change.fieldName]
    if (attribute) {
      const before = change.oldValue as Record<string, unknown>
      lines.push(withValues(line, { [attribute]: before[attribute] ?? null }))
    }
  }

  return unclear.size === 0
    ? lines
    : [
        ...lines.filter((line) => !unclear.has(childOf(line))),
        ...ours.filter((line) => unclear.has(childOf(line))),
      ]
}

/**
 * Bring the lines main released onto a branch's working copy, as a rebase
 * brings the fields and `FileService.mergeFilesFromMain` the files.
 *
 * A line only one side changed is settled by that change, a removal included.
 * One that both changed needs a side, and without it nothing is written: the
 * callers put the question before they open their transaction, so reaching here
 * without an answer means main moved in between.
 *
 * The working copy must hold the branch's lines already, and the merged
 * content: what a line may say depends on the option model it hangs under.
 *
 * Returns what changed, for the caller's commit, and the items the changed
 * lines name, for the caches that show them.
 */
export async function mergeLinesFromMain(args: {
  baseItemId: string | null
  workingCopy: { id: string; masterId: string; itemNumber: string }
  theirItemId: string
  branchId: string
  userId: string
  sideOf: (change: LineChange) => LineMergeSide | null
  tx: TransactionClient
}): Promise<{ fieldChanges: Array<FieldChange>; targetIds: Array<string> }> {
  const { baseItemId, workingCopy, theirItemId, branchId, userId, tx } = args

  const before = await linesOf(
    [...(baseItemId ? [baseItemId] : []), workingCopy.id, theirItemId],
    tx,
  )
  const ours = before.get(workingCopy.id) ?? []
  const theirs = before.get(theirItemId) ?? []
  const changes = planLineMerge({
    base: baseItemId
      ? linesAsTaken(
          before.get(baseItemId) ?? [],
          ours,
          await changesInPlace(baseItemId, workingCopy.id, tx),
        )
      : [],
    ours: await besideMains(branchId, ours, theirs, tx),
    theirs,
  })
  const unanswered = changes.find(
    (change) => change.conflict && !args.sideOf(change),
  )
  if (unanswered) {
    throw new ConflictError(
      `${unanswered.display.fieldName} was changed on main and on the branch; choose which one to keep`,
      { operation: 'mergeLinesFromMain' },
    )
  }
  const actions = lineMergeActions(changes, args.sideOf)
  const { take } = actions
  // As the branch has them, with the child each of them names
  const dropped = new Set(actions.drop.map((line) => line.row.id))
  const drop = ours.filter((line) => dropped.has(line.row.id))

  if (drop.length > 0) {
    await tx.delete(itemRelationships).where(
      inArray(
        itemRelationships.id,
        drop.map((line) => line.row.id),
      ),
    )
  }
  if (take.length > 0) {
    await ItemRelationshipService.copyRelationshipsToItem({
      sourceItemId: theirItemId,
      targetItemId: workingCopy.id,
      only: new Set(take.map((line) => line.row.id)),
      userId,
      tx,
    })
  }

  const held = new Set(ours.map((line) => line.row.id))
  const merged = await nameCurrentChildren({
    lines: (await linesOf([workingCopy.id], tx)).get(workingCopy.id) ?? [],
    theirs,
    branchId,
    tx,
  })
  const added = merged.filter((line) => !held.has(line.row.id))

  const childrenBefore = new Set(ours.map(childOf))
  await assertNoLoop(
    workingCopy,
    added.filter((line) => !childrenBefore.has(childOf(line))),
    branchId,
    tx,
  )
  // Main can have retired the option value a line of the branch hangs under,
  // or the branch the one a line of main's does. The gate every edit of the
  // option model passes answers for the two together as well.
  if (merged.some((line) => line.row.option !== null)) {
    const part = (
      await tx
        .select({ optionModel: parts.optionModel, makes: parts.makes })
        .from(parts)
        .where(eq(parts.itemId, workingCopy.id))
        .limit(1)
    ).at(0)
    if (part) {
      await VariantService.assertPartVariantWrite(workingCopy.id, part, {}, tx)
    }
  }

  await ItemRelationshipService.clearDesignationOfNestedTargets(
    added.map((line) => line.row),
    tx,
  )
  for (const [cause, lines] of [
    ['unlink', drop],
    ['link', added],
  ] as const) {
    for (const type of new Set(lines.map((l) => l.row.relationshipType))) {
      await runRelationshipEffects(tx, type, {
        cause,
        actorId: userId,
        sourceId: workingCopy.id,
        targetMasterIds: [
          ...new Set(
            lines
              .filter((line) => line.row.relationshipType === type)
              .map((line) => line.targetMasterId),
          ),
        ],
      })
    }
  }
  const byUser = (line: ItemLine) => ({ edge: line.row, actorId: userId })
  await publishStructureEdges(tx, RELATIONSHIP_REMOVED, drop.map(byUser))
  await publishStructureEdges(tx, RELATIONSHIP_ADDED, added.map(byUser))

  return {
    fieldChanges: [
      ...drop.map((line) => lineFieldChange('removed', line)),
      ...added.map((line) => lineFieldChange('added', line)),
    ],
    targetIds: [...drop, ...added].map((line) => line.row.targetId),
  }
}

/** The entry the relationship service records for a line edited by hand. */
export function lineFieldChange(
  what: 'added' | 'removed',
  { row, targetNumber }: Pick<ItemLine, 'row' | 'targetNumber'>,
): FieldChange {
  const line = {
    targetId: row.targetId,
    targetItemNumber: targetNumber,
    quantity: row.quantity,
    findNumber: row.findNumber,
    referenceDesignator: row.referenceDesignator,
    option: row.option,
    targetMakeCode: row.targetMakeCode,
  }
  return {
    fieldName: `${row.relationshipType.toLowerCase()}_${what}`,
    fieldPath: `relationships.${row.relationshipType}`,
    oldValue: what === 'removed' ? line : null,
    newValue: what === 'added' ? line : null,
    fieldCategory: 'relationship',
  }
}

/** The branch's own version of each of `masterIds` it has one of. */
async function heldOnBranch(
  branchId: string,
  masterIds: Array<string>,
  tx: TransactionClient,
): Promise<Map<string, { itemId: string | null; deleted: boolean }>> {
  if (masterIds.length === 0) return new Map()
  const rows = await tx
    .select({
      masterId: branchItems.itemMasterId,
      itemId: branchItems.currentItemId,
      changeType: branchItems.changeType,
    })
    .from(branchItems)
    .where(
      and(
        eq(branchItems.branchId, branchId),
        inArray(branchItems.itemMasterId, masterIds),
        // Without a change the row tracks a version that is main's
        isNotNull(branchItems.changeType),
      ),
    )
  return new Map(
    rows.map(({ masterId, itemId, changeType }) => [
      masterId,
      { itemId, deleted: changeType === 'deleted' },
    ]),
  )
}

/**
 * Point each line at the version of its child the branch works with: the
 * branch's own where it has one, else the one main's line names. Neither side
 * chose the version, so it is not a change and is not reported as one.
 */
async function nameCurrentChildren(args: {
  lines: Array<ItemLine>
  theirs: Array<ItemLine>
  branchId: string
  tx: TransactionClient
}): Promise<Array<ItemLine>> {
  const { lines, theirs, branchId, tx } = args
  const held = await heldOnBranch(
    branchId,
    [...new Set(lines.map((line) => line.targetMasterId))],
    tx,
  )
  const byKey = grouped(lines, (line) => line.key)
  const named = grouped(theirs, (line) => line.key)

  const moved: Array<ItemLine> = []
  const current = lines.map((line) => {
    const { row } = line
    const own = held.get(line.targetMasterId)
    const ownId = own && !own.deleted ? own.itemId : null
    const targetId = ownId ?? named.get(line.key)?.[0]?.row.targetId
    // One line can be there twice, under two versions of the child. Naming one
    // version in both would make them one row to the database, and of two on
    // main neither is the one this line stands for.
    const twice =
      byKey.get(line.key)?.length !== 1 ||
      (!ownId && (named.get(line.key)?.length ?? 0) > 1)
    if (twice || !targetId || targetId === row.targetId) return line
    // A claim checked against the version this branch then revised follows it,
    // as it does when the two are released together. One checked against a
    // version main has replaced stays with it, and reads as suspect.
    const metadata = ownId
      ? carryAffirmation(row.metadata, {
          fromSourceId: row.sourceId,
          toSourceId: row.sourceId,
          resolveTarget: (id) => (id === row.targetId ? ownId : id),
        })
      : row.metadata
    const renamed = { ...line, row: { ...row, targetId, metadata } }
    moved.push(renamed)
    return renamed
  })
  // Every row is there already, so this only ever updates: one statement for
  // many lines, each with a version of its own to name.
  for (let i = 0; i < moved.length; i += LINES_PER_WRITE) {
    await tx
      .insert(itemRelationships)
      .values(moved.slice(i, i + LINES_PER_WRITE).map((line) => line.row))
      .onConflictDoUpdate({
        target: itemRelationships.id,
        set: {
          targetId: sql`excluded.target_id`,
          metadata: sql`excluded.metadata`,
        },
      })
  }

  await assertExecutionsExist(
    moved.filter((line) => line.row.targetMakeCode !== null),
    tx,
  )
  return current
}

/**
 * An execution is a code on one version of the child, so a line that now names
 * another version may pin one that is not there.
 */
async function assertExecutionsExist(
  lines: Array<ItemLine>,
  tx: TransactionClient,
): Promise<void> {
  if (lines.length === 0) return
  const makes = new Map(
    (
      await tx
        .select({ itemId: parts.itemId, makes: parts.makes })
        .from(parts)
        .where(
          inArray(
            parts.itemId,
            lines.map((line) => line.row.targetId),
          ),
        )
    ).map((part) => [part.itemId, part.makes ?? []]),
  )
  const missing = lines.find(
    ({ row }) =>
      !makes
        .get(row.targetId)
        ?.some((make) => make.code === row.targetMakeCode && make.active),
  )
  if (!missing) return
  const why = `${missing.targetNumber} no longer has the execution ${missing.row.targetMakeCode} that a BOM line pins`
  throw new ValidationError(why, [
    { field: 'targetMakeCode', message: why, code: 'TARGET_MAKE_NOT_FOUND' },
  ])
}

/**
 * Refuse a child taken over from main that would put the item beneath itself,
 * the structure read as the branch sees it: its own versions where it has them,
 * main's elsewhere. Each side alone can be a tree and the two together a loop.
 */
async function assertNoLoop(
  item: { masterId: string; itemNumber: string },
  added: Array<ItemLine>,
  branchId: string,
  tx: TransactionClient,
): Promise<void> {
  const nesting = grouped(
    added.filter(
      ({ row }) =>
        row.relationshipType === 'BOM' ||
        catalogEntry(row.relationshipType)?.acyclic,
    ),
    (line) => line.row.relationshipType,
  )
  for (const [type, children] of nesting) {
    // Walked together, one level at a time, so that what costs is how deep the
    // structure is and not how much was added. Each item is remembered with
    // the added child it was first found beneath.
    const beneath = new Map(
      children.map((child) => [child.targetMasterId, child]),
    )
    let level = [...beneath.keys()]
    while (level.length > 0 && !beneath.has(item.masterId)) {
      const next: Array<string> = []
      for (const { parent, child } of await childrenOnBranch(
        branchId,
        level,
        type,
        tx,
      )) {
        const start = beneath.get(parent)
        if (!start || beneath.has(child)) continue
        beneath.set(child, start)
        next.push(child)
      }
      level = next
    }

    const start = beneath.get(item.masterId)
    if (!start) continue
    const why =
      start.targetMasterId === item.masterId
        ? `Main puts ${item.itemNumber} beneath itself`
        : `Main puts ${start.targetNumber} beneath ${item.itemNumber}, and on this branch ${item.itemNumber} is already beneath ${start.targetNumber}. Change one of the two first`
    throw new ValidationError(why, [{ field: 'targetId', message: why }])
  }
}

/**
 * What sits directly beneath each of `masterIds` on the branch: read from the
 * branch's own version of an item where it has one, from main's elsewhere.
 */
async function childrenOnBranch(
  branchId: string,
  masterIds: Array<string>,
  relationshipType: string,
  tx: TransactionClient,
): Promise<Array<{ parent: string; child: string }>> {
  const held = await heldOnBranch(branchId, masterIds, tx)
  const own = [...held.values()].flatMap(({ itemId, deleted }) =>
    itemId && !deleted ? [itemId] : [],
  )
  const others = masterIds.filter((masterId) => !held.has(masterId))
  const child = alias(items, 'child')
  return tx
    .selectDistinct({ parent: items.masterId, child: child.masterId })
    .from(items)
    .innerJoin(
      itemRelationships,
      and(
        eq(itemRelationships.sourceId, items.id),
        eq(itemRelationships.relationshipType, relationshipType),
      ),
    )
    .innerJoin(child, eq(itemRelationships.targetId, child.id))
    .where(
      or(
        inArray(items.id, own),
        and(inArray(items.masterId, others), notDeleted(), currentOnMain(tx)),
      ),
    )
}
