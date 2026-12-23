// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Editing items that already exist, from a run nobody steers line by line: a
 * sheet import, a design-engine materialization.
 *
 * Such a run writes freely on what it created itself. On anything else it has
 * its author's standing and no more. Two questions follow, answered here so
 * that every run answers them the same way:
 *
 *   - which version of an item is meant (`visibleItemsByNumber`,
 *     `visibleItemsByMaster`): the one the run's branch shows, else main's,
 *     never another branch's;
 *   - which row may be written (`SystemEdits.open`): on a branch, the branch's
 *     own working copy, under the author's checkout.
 *
 * The write that follows still passes the ordinary gate
 * (`ItemEditPolicy.requireContentEditable`), which on main is the whole
 * answer. Nothing here takes a transaction: a checkout is its own.
 */

import {
  and,
  eq,
  inArray,
  isNull,
  like,
  ne,
  not,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { branchItems, branches, itemRelationships, items } from '../db/schema'
import { AppError, NotFoundError, ValidationError } from '../errors'
import { ChangeOrderService } from '../items/services/ChangeOrderService'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { serviceLogger } from '../logging/logger'
import { RevisionService } from './RevisionService'
import { BranchService } from './BranchService'
import { CheckoutService } from './CheckoutService'
import type { SQL } from 'drizzle-orm'
import type { OptionCondition } from '@cascadia/commons/types/variants'

export type ItemRow = typeof items.$inferSelect

/** Where a run works: a design's main, or one of its branches. */
export interface EditContext {
  designId: string
  /** Absent on main. */
  branchId?: string
}

/**
 * The context a design and an optional branch name.
 *
 * Both ids come from the caller, and access is decided on each by itself, so
 * a pair that does not belong together is refused: rows would land in one
 * design and their lines in the other. Main's own branch is main.
 */
export async function resolveEditContext(
  designId: string,
  branchId?: string,
): Promise<EditContext> {
  if (!branchId) return { designId }
  const branch = await BranchService.getById(branchId)
  if (!branch) throw new NotFoundError('Branch', branchId)
  if (branch.designId !== designId) {
    throw new ValidationError('The branch does not belong to this design')
  }
  return branch.branchType === 'main' ? { designId } : { designId, branchId }
}

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

const addedElsewhere = alias(branchItems, 'added_elsewhere')

/**
 * Rows of `items` that are main's current versions.
 *
 * `isCurrent` alone does not say so: an item created on a branch is current
 * from the start. Until its branch merges, it is told from main's by the
 * branch's working revision, or by the branch that still tracks it as added.
 */
function currentOnMain(): SQL {
  return and(
    eq(items.isCurrent, true),
    not(like(items.revision, '-_%')),
    or(
      ne(items.revision, RevisionService.getUnreleasedRevision()),
      notExists(
        db
          .select({ id: addedElsewhere.id })
          .from(addedElsewhere)
          .innerJoin(branches, eq(addedElsewhere.branchId, branches.id))
          .where(
            and(
              eq(addedElsewhere.currentItemId, items.id),
              eq(addedElsewhere.changeType, 'added'),
              ne(branches.branchType, 'main'),
            ),
          ),
      ),
    ),
  )!
}

/**
 * The version of each matching item a context sees: what its branch tracks,
 * less what the branch deleted, and main's current version of the rest.
 */
async function visibleItems(
  { designId, branchId }: EditContext,
  matching: (chunk: Array<string>) => SQL,
  values: Iterable<string>,
): Promise<Array<ItemRow>> {
  const wanted = [...new Set(values)]
  const found: Array<ItemRow> = []
  for (let i = 0; i < wanted.length; i += LOOKUP_CHUNK) {
    const rows = await db
      .select({ item: items })
      .from(items)
      .leftJoin(
        branchItems,
        branchId
          ? and(
              eq(branchItems.branchId, branchId),
              eq(branchItems.itemMasterId, items.masterId),
            )
          : sql`false`,
      )
      .where(
        and(
          matching(wanted.slice(i, i + LOOKUP_CHUNK)),
          eq(items.designId, designId),
          notDeleted(),
          or(
            and(isNull(branchItems.id), currentOnMain()),
            and(
              eq(branchItems.currentItemId, items.id),
              or(
                isNull(branchItems.changeType),
                ne(branchItems.changeType, 'deleted'),
              ),
            ),
          ),
        ),
      )
      // The branch's own rows first, for a number both sides have given out
      .orderBy(isNull(branchItems.id))
    found.push(...rows.map((row) => row.item))
  }
  return found
}

/**
 * Items of one type by exact number, as the context sees them, keyed by
 * lowercased number. A number the context does not show is absent.
 */
export async function visibleItemsByNumber(
  context: EditContext,
  itemType: string,
  itemNumbers: Iterable<string>,
): Promise<Map<string, ItemRow>> {
  const wanted = [...itemNumbers]
    .map((itemNumber) => itemNumber.trim().toLowerCase())
    .filter(Boolean)
  const rows = await visibleItems(
    context,
    (chunk) =>
      and(
        eq(items.itemType, itemType),
        inArray(sql`lower(${items.itemNumber})`, chunk),
      )!,
    wanted,
  )
  const byNumber = new Map<string, ItemRow>()
  for (const row of rows) {
    const key = row.itemNumber.toLowerCase()
    if (!byNumber.has(key)) byNumber.set(key, row)
  }
  return byNumber
}

/** The same, for items already known by master, keyed by master id. */
export async function visibleItemsByMaster(
  context: EditContext,
  masterIds: Iterable<string>,
): Promise<Map<string, ItemRow>> {
  const rows = await visibleItems(
    context,
    (chunk) => inArray(items.masterId, chunk),
    masterIds,
  )
  return new Map(rows.map((row) => [row.masterId, row]))
}

/** What tells two lines of one part under one assembly apart. */
interface BomLineIdentity {
  option?: OptionCondition | null
  targetMakeCode?: string | null
  referenceDesignator?: string | null
}

/**
 * Whether an assembly already lists a part: on this very line, or, with no
 * line given, at all.
 *
 * Asked of the child's master, not its version: a line keeps naming the
 * version it was drawn to, so once the child has a working copy or a new
 * revision, comparing ids would add the same line again.
 */
export async function listsBomLine(
  parentId: string,
  childMasterId: string,
  line?: BomLineIdentity,
): Promise<boolean> {
  const lines = await db
    .select({
      option: itemRelationships.option,
      targetMakeCode: itemRelationships.targetMakeCode,
      referenceDesignator: itemRelationships.referenceDesignator,
    })
    .from(itemRelationships)
    .innerJoin(items, eq(itemRelationships.targetId, items.id))
    .where(
      and(
        eq(itemRelationships.sourceId, parentId),
        eq(itemRelationships.relationshipType, 'BOM'),
        eq(items.masterId, childMasterId),
      ),
    )
  if (!line) return lines.length > 0
  const key = (of: BomLineIdentity) =>
    ItemRelationshipService.edgeKey({
      sourceId: parentId,
      targetId: childMasterId,
      relationshipType: 'BOM',
      ...of,
    })
  const wanted = key(line)
  return lines.some((existing) => key(existing) === wanted)
}

/**
 * Refuse an item no change order could release an edit of: a retired one, or
 * one whose lifecycle configures neither action for its state. Asked before
 * the checkout, which would track the item and then list nothing.
 */
export async function assertReleasable(item: ItemRow): Promise<void> {
  const action = await ChangeOrderService.inferChangeAction(
    item.itemType,
    item.state,
  )
  if (!action) {
    throw new ValidationError(
      `${item.itemNumber} cannot be changed: no release or revise action is configured for ${item.itemType} items in "${item.state}" state`,
    )
  }
}

/**
 * The items one run has open for editing, and the locks it took to open them.
 *
 * Open an item before writing to it and write to the row that comes back;
 * close when the run ends, however it ends. A lock the author already held is
 * used and left alone; one the run took is given back.
 */
export class SystemEdits {
  private readonly opened = new Map<string, ItemRow>()
  private readonly taken = new Set<string>()

  constructor(
    private readonly context: EditContext,
    private readonly userId: string,
  ) {}

  /**
   * The row to write for an item this context sees.
   *
   * On main it is the item itself, and the write's own gate decides. On a
   * branch the item is checked out, which lists it on the change order or is
   * refused, and the branch is given its own version where it still shares
   * main's.
   */
  async open(item: ItemRow): Promise<ItemRow> {
    const { branchId } = this.context
    if (!branchId) return item
    const already = this.opened.get(item.masterId)
    if (already) return already
    await assertReleasable(item)
    try {
      const row = await this.openOnBranch(item, branchId)
      this.opened.set(item.masterId, row)
      return row
    } catch (error) {
      // The services below name an item by its ids, if at all; whoever reads
      // this knows it by number
      if (!(error instanceof AppError)) throw error
      const reason =
        error instanceof NotFoundError
          ? 'it has no version on main to start from'
          : error.message
      throw new AppError(
        error.code,
        `${item.itemNumber} cannot be checked out: ${reason}`,
        { cause: error },
      )
    }
  }

  private async openOnBranch(
    item: ItemRow,
    branchId: string,
  ): Promise<ItemRow> {
    const target = { branchId, itemMasterId: item.masterId }
    const before = await this.trackedRow(target)

    const claimed = await CheckoutService.checkout(target, this.userId)
    if (before?.checkedOutBy !== this.userId) this.taken.add(item.masterId)
    if (claimed.changeType) {
      const current = claimed.currentItemId
        ? await db
            .select()
            .from(items)
            .where(eq(items.id, claimed.currentItemId))
            .limit(1)
        : []
      const row = current.at(0)
      if (!row) throw new NotFoundError('Item', item.masterId)
      return row
    }

    // A checkout alone leaves the branch on main's own row, whatever its
    // state. Saving nothing gives the branch its copy, lines and files
    // included, exactly as a first save by hand does.
    try {
      const saved = await CheckoutService.saveChanges(
        {
          branchId,
          itemId: item.id,
          changes: {},
          commitMessage: `Opened ${item.itemNumber} for editing`,
        },
        this.userId,
        { dispatchGuards: false },
      )
      return saved.item
    } catch (error) {
      // Nothing changed, so nothing stays on the change order
      if (!before) {
        this.taken.delete(item.masterId)
        await CheckoutService.cancelCheckout(
          item.masterId,
          branchId,
          this.userId,
        )
        await ChangeOrderService.unregisterBranchChange(branchId, item.masterId)
      }
      throw error
    }
  }

  private async trackedRow(target: {
    branchId: string
    itemMasterId: string
  }): Promise<typeof branchItems.$inferSelect | undefined> {
    const rows = await db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, target.branchId),
          eq(branchItems.itemMasterId, target.itemMasterId),
        ),
      )
      .limit(1)
    return rows.at(0)
  }

  /**
   * Give back the locks this run took. A failure is logged and no more: the
   * run's own outcome, or its own error, is what the caller has to hear.
   */
  async close(): Promise<void> {
    const { branchId } = this.context
    if (!branchId) return
    for (const masterId of this.taken) {
      try {
        await CheckoutService.checkin(masterId, branchId, this.userId)
      } catch (error) {
        serviceLogger.warn(
          { err: error, itemMasterId: masterId, branchId },
          'Could not release a checkout taken by a system edit',
        )
      }
    }
    this.taken.clear()
    this.opened.clear()
  }
}
