// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the materialization access and integrity suites share: hand-written
 * artifacts, and a whole-row reading of what a session could have changed.
 *
 * The artifacts go in through `PATCH /sessions/:id`, as a client writes them,
 * so nothing here depends on a stage having run and no AI provider is called.
 */

import { and, asc, eq, inArray, or } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@/db/schema'
import type {
  BomDraft,
  BomNodeDraft,
  RequirementDraft,
} from '@/design-engine/types'
import { RevisionService } from '@/services/RevisionService'
import {
  branchItems,
  branches,
  commits,
  designs,
  itemRelationships,
  items,
  parts,
} from '@/db/schema'

type Db = PostgresJsDatabase<typeof schema>

/** A part the session creates. */
export function newPart(
  tempId: string,
  children: Array<BomNodeDraft> = [],
): BomNodeDraft {
  return {
    tempId,
    name: `New ${tempId}`,
    isNew: true,
    quantity: 1,
    partType: 'Manufacture',
    children,
    requirementTempIds: [],
    rationale: 'Written by the test',
    confidence: 1,
  }
}

/** A part that already exists in PLM, named by its item id. */
export function existingPart(
  tempId: string,
  existingItemId: string | undefined,
  children: Array<BomNodeDraft> = [],
): BomNodeDraft {
  return { ...newPart(tempId, children), isNew: false, existingItemId }
}

export function bomOf(rootAssembly: BomNodeDraft): BomDraft {
  return {
    rootAssembly,
    proposedParts: [],
    requirementsCoverage: {},
    uncoveredRequirements: [],
    validationIssues: [],
  }
}

export function requirementDraft(
  tempId: string,
  extra: Partial<RequirementDraft> = {},
): RequirementDraft {
  return {
    tempId,
    name: `Requirement ${tempId}`,
    description: 'Written by the test',
    requirementType: 'Functional',
    priority: 'medium',
    verificationMethod: 'Test',
    rationale: 'Written by the test',
    confidence: 1,
    source: 'user',
    ...extra,
  }
}

/**
 * Everything these users and designs hold in PLM: the designs of the
 * programs, their branches, tracking and history, and every item and line in
 * one of the designs or written by one of the users. Compared whole, so a row
 * created, changed or removed anywhere among them shows.
 */
export async function readPlm(
  db: Db,
  scope: { programIds: Array<string>; userIds: Array<string> },
) {
  const designRows = await db
    .select()
    .from(designs)
    .where(
      or(
        inArray(designs.programId, scope.programIds),
        inArray(designs.createdBy, scope.userIds),
      ),
    )
    .orderBy(asc(designs.id))
  const designIds = designRows.map((design) => design.id)
  const itemRows = await db
    .select()
    .from(items)
    .where(
      or(
        inArray(items.designId, designIds),
        inArray(items.createdBy, scope.userIds),
      ),
    )
    .orderBy(asc(items.id))
  const itemIds = itemRows.map((item) => item.id)
  const branchRows = await db
    .select()
    .from(branches)
    .where(inArray(branches.designId, designIds))
    .orderBy(asc(branches.id))
  const branchIds = branchRows.map((branch) => branch.id)
  return {
    designs: designRows,
    items: itemRows,
    lines: await db
      .select()
      .from(itemRelationships)
      .where(
        or(
          inArray(itemRelationships.sourceId, itemIds),
          inArray(itemRelationships.targetId, itemIds),
          inArray(itemRelationships.createdBy, scope.userIds),
        ),
      )
      .orderBy(asc(itemRelationships.id)),
    branches: branchRows,
    tracking: await db
      .select()
      .from(branchItems)
      .where(inArray(branchItems.branchId, branchIds))
      .orderBy(asc(branchItems.id)),
    commits: await db
      .select()
      .from(commits)
      .where(inArray(commits.branchId, branchIds))
      .orderBy(asc(commits.id)),
  }
}

/**
 * Everything main holds in one design: every version of its items that no
 * branch is still drafting, their part data and lines, main's tracking rows
 * and main's history.
 */
export async function readMain(db: Db, designId: string) {
  const [main] = await db
    .select()
    .from(branches)
    .where(
      and(eq(branches.designId, designId), eq(branches.branchType, 'main')),
    )
  if (!main) throw new Error(`Design ${designId} has no main branch`)
  const itemRows = (
    await db
      .select()
      .from(items)
      .where(eq(items.designId, designId))
      .orderBy(asc(items.id))
  ).filter(
    // A draft on main is a working revision too; a branch's names its branch.
    (row) =>
      row.revision === RevisionService.getUnreleasedRevision() ||
      !RevisionService.isWorkingRevision(row.revision),
  )
  const ids = itemRows.map((row) => row.id)
  return {
    items: itemRows,
    parts: await db
      .select()
      .from(parts)
      .where(inArray(parts.itemId, ids))
      .orderBy(asc(parts.itemId)),
    lines: await db
      .select()
      .from(itemRelationships)
      .where(inArray(itemRelationships.sourceId, ids))
      .orderBy(asc(itemRelationships.id)),
    tracking: await db
      .select()
      .from(branchItems)
      .where(eq(branchItems.branchId, main.id))
      .orderBy(asc(branchItems.itemMasterId)),
    commits: await db
      .select({ id: commits.id })
      .from(commits)
      .where(eq(commits.branchId, main.id))
      .orderBy(asc(commits.id)),
  }
}

type Rows = Record<string, Array<object>>

/** Enough of a row to recognise it in a failure. */
function labelOf(row: object): string {
  const { itemType, itemNumber, revision, name, code, sourceId, targetId } =
    row as Record<string, unknown>
  const label = [itemType, code, itemNumber, revision, name, sourceId, targetId]
    .filter((part) => part !== undefined && part !== null)
    .join(' ')
  return label || JSON.stringify(row)
}

/**
 * What differs between two readings, one entry per row, down to the columns.
 * Empty when they are identical; otherwise the failure names what was written
 * instead of printing both readings.
 */
export function rowChanges(before: Rows, after: Rows): Array<string> {
  const changes: Array<string> = []
  for (const [table, rows] of Object.entries(after)) {
    const keyOf = (row: object) => {
      const { id, itemId } = row as { id?: string; itemId?: string }
      return id ?? itemId ?? JSON.stringify(row)
    }
    const old = new Map((before[table] ?? []).map((row) => [keyOf(row), row]))
    for (const row of rows) {
      const previous = old.get(keyOf(row))
      old.delete(keyOf(row))
      if (!previous) {
        changes.push(`${table}: added ${labelOf(row)}`)
        continue
      }
      const columns = Object.entries(row)
        .filter(
          ([column, value]) =>
            JSON.stringify(value) !==
            JSON.stringify((previous as Record<string, unknown>)[column]),
        )
        .map(([column]) => column)
      if (columns.length > 0) {
        changes.push(
          `${table}: changed ${columns.join(', ')} of ${labelOf(row)}`,
        )
      }
    }
    for (const row of old.values()) {
      changes.push(`${table}: removed ${labelOf(row)}`)
    }
  }
  return changes
}

/**
 * The change-order workflow both suites run: a review state, a releasing end
 * and a cancelling one, and the way back from review.
 */
export const TEST_CHANGE_ORDER_WORKFLOW = {
  states: [
    { id: 'Draft', name: 'Draft', isInitial: true, isFinal: false },
    { id: 'InReview', name: 'In review', isInitial: false, isFinal: false },
    {
      id: 'Approved',
      name: 'Approved',
      isInitial: false,
      isFinal: true,
      finalKind: 'release',
    },
    {
      id: 'Cancelled',
      name: 'Cancelled',
      isInitial: false,
      isFinal: true,
      finalKind: 'cancel',
    },
  ],
  transitions: [
    { id: 't1', name: 'Submit', fromStateId: 'Draft', toStateId: 'InReview' },
    {
      id: 't2',
      name: 'Approve',
      fromStateId: 'InReview',
      toStateId: 'Approved',
    },
    { id: 't3', name: 'Return', fromStateId: 'InReview', toStateId: 'Draft' },
    { id: 't4', name: 'Cancel', fromStateId: 'Draft', toStateId: 'Cancelled' },
  ],
  applicableItemTypes: ['ChangeOrder'],
}
