// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What exists only on somebody else's branch is not yet a thing others can use.
 *
 * An item created on a change order or in a workspace is on its design's main
 * once a change order has released it, and not before. The same holds for the
 * working copy a branch has of an item main does have. Until then only the
 * branch itself may use such a row: put it on its list, draw a line to it,
 * release it. Another branch that did would publish work its owner has not
 * finished, and would hold on to a row the owner is free to discard.
 *
 * The branches of one change order are one branch in this respect, one per
 * design it touches. An archived branch counts like an open one: what a
 * cancelled change order left behind was never released.
 *
 * This file is the one answer to whose a row is, for the change order's list,
 * for relationship lines, for cross-design references, for the release and its
 * preview, and for the searches that offer items to pick from.
 */

import { and, eq, exists, inArray, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notDeleted, notWorkingRevision } from '../db/filters'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  items,
} from '../db/schema'
import { ValidationError } from '../errors'
import { resolveEdgeGuardEnd } from '../items/traceability-relationships'
import { currentOnMain, mainVersions } from './main-version'
import { RevisionService } from './RevisionService'
import type { SQL } from 'drizzle-orm'
import type { TransactionClient } from '../db'

type Client = TransactionClient | typeof db
type ItemRow = typeof items.$inferSelect
type NamedItem = Pick<ItemRow, 'id' | 'masterId' | 'itemNumber' | 'revision'> &
  Partial<Pick<ItemRow, 'isCurrent'>>

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

/**
 * Whose a branch is: its change order's, or its own when it has none. Two
 * branches with one owner may use what either of them holds.
 */
type Owner = string
type OwnedBranch = Pick<
  typeof branches.$inferSelect,
  'id' | 'branchType' | 'changeOrderItemId'
>
const ownerOf = (branch: Omit<OwnedBranch, 'branchType'>): Owner =>
  branch.changeOrderItemId ?? branch.id

/** Whose drafts whoever works on this branch may use: nobody's on main. */
export const ownersOn = (branch: OwnedBranch): ReadonlySet<Owner> =>
  new Set(branch.branchType === BRANCH_TYPES.main ? [] : [ownerOf(branch)])

/** One branch that tracks an item. */
interface Tracking {
  itemMasterId: string
  currentItemId: string | null
  changeType: string | null
  onMain: boolean
  isOpen: boolean
  owner: Owner
}

async function trackingOf(
  masterIds: Iterable<string>,
  client: Client,
): Promise<Map<string, Array<Tracking>>> {
  const wanted = [...new Set(masterIds)]
  const tracking = new Map<string, Array<Tracking>>()
  for (let i = 0; i < wanted.length; i += LOOKUP_CHUNK) {
    const rows = await client
      .select({
        itemMasterId: branchItems.itemMasterId,
        currentItemId: branchItems.currentItemId,
        changeType: branchItems.changeType,
        branchId: branches.id,
        branchType: branches.branchType,
        isArchived: branches.isArchived,
        changeOrderItemId: branches.changeOrderItemId,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        inArray(branchItems.itemMasterId, wanted.slice(i, i + LOOKUP_CHUNK)),
      )
    for (const row of rows) {
      const ofItem = tracking.get(row.itemMasterId) ?? []
      ofItem.push({
        itemMasterId: row.itemMasterId,
        currentItemId: row.currentItemId,
        changeType: row.changeType,
        onMain: row.branchType === BRANCH_TYPES.main,
        isOpen: row.isArchived !== true,
        owner: ownerOf({
          id: row.branchId,
          changeOrderItemId: row.changeOrderItemId,
        }),
      })
      tracking.set(row.itemMasterId, ofItem)
    }
  }
  return tracking
}

/** The masters some revision of which was released, whatever became of it. */
async function everReleased(
  masterIds: Array<string>,
  client: Client,
): Promise<Set<string>> {
  if (masterIds.length === 0) return new Set()
  const rows = await client
    .selectDistinct({ masterId: items.masterId })
    .from(items)
    .where(and(inArray(items.masterId, masterIds), notWorkingRevision()))
  return new Set(rows.map((row) => row.masterId))
}

// ----------------------------------------------------------------------------
// The one answer
// ----------------------------------------------------------------------------

/** Why an item cannot be used, in the two halves a refusal is made of. */
export interface ForeignDraft {
  /** What it is, as a clause without its full stop. */
  what: string
  /** What somebody who wants to use it can do. */
  instead: string
}

/** The refusal for somebody who wants to use the item. */
export const foreignDraftReason = ({ what, instead }: ForeignDraft): string =>
  `${what}. ${instead}`

/**
 * Those of `rows` that only a branch of somebody else holds, by row id.
 * `owners` are the ones who want to use them: a change order's id, or a
 * workspace branch's. Main is nobody, for main owns no draft.
 */
export async function findForeignDrafts(
  rows: Array<NamedItem>,
  owners: ReadonlySet<Owner>,
  client: Client = db,
): Promise<Map<string, ForeignDraft>> {
  const tracking = await trackingOf(
    rows.map((row) => row.masterId),
    client,
  )
  /** The branches an item was created on, when it is on no other. */
  const bornOn = (row: NamedItem): Array<Tracking> => {
    const ofItem = tracking.get(row.masterId) ?? []
    if (ofItem.some((t) => t.onMain)) return []
    const added = ofItem.filter((t) => t.changeType === 'added')
    return added.some((t) => owners.has(t.owner)) ? [] : added
  }
  const released = await everReleased(
    rows.filter((row) => bornOn(row).length > 0).map((row) => row.masterId),
    client,
  )

  const foreign = new Map<string, ForeignDraft>()
  for (const row of rows) {
    const born = released.has(row.masterId) ? [] : bornOn(row)
    if (born.some((t) => t.isOpen)) {
      foreign.set(row.id, {
        what: `${row.itemNumber} exists only as a draft on another change order or workspace`,
        instead: 'It can be used here once a change order has released it.',
      })
      continue
    }
    if (born.length > 0) {
      foreign.set(row.id, {
        what: `${row.itemNumber} is an unreleased draft of a change order or workspace that is closed`,
        instead: 'Create the item again here instead.',
      })
      continue
    }
    const ofItem = tracking.get(row.masterId) ?? []
    // The current version of an item no branch has is main's, whatever its
    // revision looks like
    if (ofItem.length === 0 && row.isCurrent) continue
    if (!RevisionService.isBranchRevision(row.revision)) continue
    const holding = ofItem.filter((t) => t.currentItemId === row.id)
    if (holding.some((t) => t.onMain || owners.has(t.owner))) continue
    foreign.set(row.id, {
      what: holding.some((t) => t.isOpen)
        ? `This ${row.itemNumber} is the working copy of another change order or workspace`
        : `This ${row.itemNumber} is a working copy that no open change order or workspace has`,
      instead: 'Choose the version on main instead.',
    })
  }
  return foreign
}

/** Refuse the first of `rows` that is somebody else's. */
export async function assertNoForeignDraft(
  rows: Array<NamedItem>,
  owners: ReadonlySet<Owner>,
  client: Client = db,
): Promise<void> {
  const foreign = await findForeignDrafts(rows, owners, client)
  const first = rows.map((row) => foreign.get(row.id)).find(Boolean)
  if (first) throw new ValidationError(foreignDraftReason(first))
}

// ----------------------------------------------------------------------------
// Relationship lines
// ----------------------------------------------------------------------------

/** One line about to be written, by the ids its writer named. */
interface NamedLine {
  sourceId: string
  targetId: string
  relationshipType: string
}

/**
 * The version of its target that each line is to name, in the order given.
 *
 * A line is read where its source is. On main that is main's version of the
 * target; on a branch it is the version that branch works with, or main's when
 * the branch has none of its own. Callers name items by whatever id they hold,
 * so a line that names an old revision, or another branch's working copy, gets
 * the version that belongs there, and a target that only somebody else's
 * branch has is refused.
 *
 * A trace link of a test case, which main keeps while nobody protects it,
 * belongs to its other end (`resolveEdgeGuardEnd`). A requirement or part
 * checked out to a change order is linked there, so the branch that has the
 * target is the one that counts; the edit guard asks who has it checked out.
 *
 * A source outside every design is on no branch and on no main either. It may
 * go on naming an old revision, and is held to main's rule for the rest.
 */
export async function resolveLineTargets(
  lines: Array<NamedLine>,
  client: Client = db,
): Promise<Array<string>> {
  const ids = [...new Set(lines.flatMap((l) => [l.sourceId, l.targetId]))]
  const rows = new Map<string, ItemRow>()
  for (let i = 0; i < ids.length; i += LOOKUP_CHUNK) {
    for (const row of await client
      .select()
      .from(items)
      .where(inArray(items.id, ids.slice(i, i + LOOKUP_CHUNK)))) {
      rows.set(row.id, row)
    }
  }
  const tracking = await trackingOf(
    [...rows.values()].map((row) => row.masterId),
    client,
  )

  /** Whose drafts the lines of an item may name. */
  const ownersOf = (row: ItemRow): ReadonlySet<Owner> => {
    if (row.itemType === 'ChangeOrder') return new Set([row.id])
    const holding = (tracking.get(row.masterId) ?? []).filter(
      (t) => t.currentItemId === row.id,
    )
    if (holding.some((t) => t.onMain)) return new Set()
    // Without a version of its own, the row a branch tracks is still main's:
    // where it changed nothing, or only deletes the item, or has closed
    return new Set(
      holding
        .filter(
          (t) =>
            t.isOpen &&
            (t.changeType === 'added' || t.changeType === 'modified'),
        )
        .map((t) => t.owner),
    )
  }

  const resolved = lines.map(({ targetId }) => targetId)
  const open: Array<{
    index: number
    target: ItemRow
    owners: ReadonlySet<Owner>
  }> = []
  for (const [index, line] of lines.entries()) {
    const source = rows.get(line.sourceId)
    const target = rows.get(line.targetId)
    // A row that is missing, or a line to itself, is the caller's to refuse
    if (!source || !target || source.masterId === target.masterId) continue

    let owners = ownersOf(source)
    if (
      owners.size === 0 &&
      (await resolveEdgeGuardEnd(source.itemType, line.relationshipType)) ===
        'target'
    ) {
      owners = ownersOf(target)
    }
    const ofTarget = tracking.get(target.masterId) ?? []
    const own = ofTarget.find(
      (t) =>
        owners.has(t.owner) &&
        (t.changeType === 'added' || t.changeType === 'modified'),
    )
    if (own?.currentItemId) {
      resolved[index] = own.currentItemId
      continue
    }
    if (ofTarget.some((t) => t.onMain && t.currentItemId === target.id)) {
      continue
    }
    if (
      !source.designId &&
      !RevisionService.isWorkingRevision(target.revision)
    ) {
      continue
    }
    open.push({ index, target, owners })
  }
  if (open.length === 0) return resolved

  const byDesign = new Map<string, Set<string>>()
  for (const { target } of open) {
    if (!target.designId) continue
    const masters = byDesign.get(target.designId) ?? new Set()
    byDesign.set(target.designId, masters.add(target.masterId))
  }
  const onMain = new Map<string, string>()
  for (const [designId, masters] of byDesign) {
    const versions = await mainVersions(designId, masters, client)
    for (const [masterId, { id }] of versions) onMain.set(masterId, id)
  }

  for (const { index, target, owners } of open) {
    const main = onMain.get(target.masterId)
    if (main) {
      resolved[index] = main
      continue
    }
    // Neither here nor on main: somebody else's, or an item main has given up,
    // which is not this rule's to judge
    const foreign = (await findForeignDrafts([target], owners, client)).get(
      target.id,
    )
    if (!foreign) continue
    const message = foreignDraftReason(foreign)
    throw new ValidationError(message, [
      {
        field:
          lines.length > 1 ? `relationships[${index}].targetId` : 'targetId',
        message,
        code: 'TARGET_ON_ANOTHER_BRANCH',
      },
    ])
  }
  return resolved
}

// ----------------------------------------------------------------------------
// Searches
// ----------------------------------------------------------------------------

const heldBy = alias(branches, 'draft_owner_branch')
const held = alias(branchItems, 'draft_owner_item')

/**
 * Rows of `items` a picker may offer: main's current versions, and the drafts
 * of `owners`, who are picking. To nobody, main's alone.
 */
export function offeredTo(
  owners: ReadonlySet<Owner>,
  client: Client = db,
): SQL {
  const onMain = currentOnMain(client)
  if (owners.size === 0) return onMain
  return or(
    onMain,
    and(
      eq(items.isCurrent, true),
      exists(
        client
          .select({ id: held.id })
          .from(held)
          .innerJoin(heldBy, eq(held.branchId, heldBy.id))
          .where(
            and(
              eq(held.currentItemId, items.id),
              eq(held.changeType, 'added'),
              ne(heldBy.branchType, BRANCH_TYPES.main),
              or(
                inArray(heldBy.changeOrderItemId, [...owners]),
                inArray(heldBy.id, [...owners]),
              ),
            ),
          ),
      ),
    ),
  )!
}

// ----------------------------------------------------------------------------
// The release
// ----------------------------------------------------------------------------

/**
 * What a change order lists although it is another branch's, by item number.
 * No service lists one any more; a change order from an earlier version may
 * still do so, and its release must not publish it.
 */
export async function findForeignDraftsListed(
  changeOrderId: string,
  client: Client = db,
): Promise<Array<ForeignDraft & { itemId: string; designId: string | null }>> {
  const listed = await client
    .select({
      id: items.id,
      masterId: items.masterId,
      itemNumber: items.itemNumber,
      revision: items.revision,
      isCurrent: items.isCurrent,
      designId: items.designId,
    })
    .from(changeOrderAffectedItems)
    .innerJoin(items, eq(changeOrderAffectedItems.affectedItemId, items.id))
    .where(
      and(
        eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
        notDeleted(),
      ),
    )
    .orderBy(items.itemNumber, items.id)
  const foreign = await findForeignDrafts(
    listed,
    new Set([changeOrderId]),
    client,
  )
  return listed.flatMap(({ id, designId }) => {
    const draft = foreign.get(id)
    return draft ? [{ ...draft, itemId: id, designId }] : []
  })
}

/** The same as a release says it, with the way to go on. */
export const listedForeignDraftReason = ({ what }: ForeignDraft): string =>
  `${what}. Take it out of this change order.`
