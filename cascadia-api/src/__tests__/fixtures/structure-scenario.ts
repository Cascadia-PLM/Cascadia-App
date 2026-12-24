// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * One released assembly that several change orders have open at once.
 *
 * Every step is the one a person takes, through the service that owns it: the
 * parts and their lines are made on main before anything is released, an
 * initial change order releases them, each later order checks items out, and
 * lines are edited under the ordinary edit gate. So what a test finds on main
 * at the end is what a customer would find there.
 *
 * Items go by the name they were made under ("ASM", "BOLT"), whichever version
 * of them is meant, and a line reads as one string. A failure then says which
 * line of which part is wrong instead of printing a wall of ids.
 */

import { and, asc, eq, inArray } from 'drizzle-orm'
import { userMetadataOf } from '@cascadia/commons/items/relationships/metadata'
import { formatOptionText } from '@cascadia/commons/types/variants'
import { checkOutShared } from './shared-checkout'
import { insertTestUserWithRole } from './users'
import type { TestDatabase } from '../helpers/db'
import type { TestUser } from './users'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { Part } from '@cascadia/commons/items/types/part'
import type { OptionCondition } from '@cascadia/commons/types/variants'
import {
  branchItems,
  changeOrderDesigns,
  itemRelationships,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'

export interface Order {
  id: string
  branchId: string
}

/** What tells two lines of one parent apart. */
export interface LineKey {
  to: string
  type?: string
  referenceDesignator?: string
  option?: OptionCondition
  targetMakeCode?: string
}

export interface LineValues {
  quantity?: string
  findNumber?: number
  metadata?: Record<string, unknown>
}

export type Line = LineKey & LineValues

export type LineRow = typeof itemRelationships.$inferSelect

interface Item {
  id: string
  masterId: string
  itemNumber: string
}

export class StructureScenario {
  user!: TestUser
  programId!: string
  designId!: string
  mainBranchId!: string
  private readonly made = new Map<string, Item>()

  constructor(private readonly testDb: Pick<TestDatabase, 'db'>) {}

  private get db() {
    return this.testDb.db
  }

  /** A program and a design with nothing in it, and an engineer who owns both. */
  async start(): Promise<void> {
    this.made.clear()
    const suffix = Math.random().toString(36).slice(2, 10).toUpperCase()
    this.user = (await insertTestUserWithRole(this.db, 'Power User')).user
    const program = await ProgramService.create(
      { name: 'Structure', code: `STR-${suffix}` },
      this.user.id,
    )
    this.programId = program.id
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Structure',
        code: `STRD-${suffix}`,
        designType: 'Engineering',
      },
      this.user.id,
    )
    this.designId = design.id
    const main = await BranchService.getMainBranch(design.id)
    if (!main) throw new Error('main branch missing')
    this.mainBranchId = main.id
  }

  // --- making things on main, before the first release ----------------------

  async part(name: string, values: Partial<Part> = {}): Promise<void> {
    await this.make('Part', name, { partType: 'Manufacture', ...values })
  }

  async document(name: string): Promise<void> {
    await this.make('Document', name)
  }

  /** An item of any type the running suite has registered. */
  async make(
    itemType: string,
    name: string,
    values: Record<string, unknown> = {},
  ): Promise<void> {
    const item: BaseItem = {
      ...values,
      itemType,
      designId: this.designId,
      itemNumber: this.numberOf(name),
      revision: '-',
      name,
    }
    const made = await ItemService.create(itemType, item, this.user.id)
    if (!made.id || !made.masterId || !made.itemNumber) {
      throw new Error(`${name} was not created`)
    }
    this.made.set(name, {
      id: made.id,
      masterId: made.masterId,
      itemNumber: made.itemNumber,
    })
  }

  /** Release everything made so far, as a design's first change order does. */
  async releaseAll(): Promise<void> {
    const first = await this.order('Initial release')
    for (const { id } of this.made.values()) {
      await ChangeOrderService.addAffectedItem(
        first.id,
        { affectedItemId: id, changeAction: 'release' },
        this.user.id,
      )
    }
    await this.release(first)
  }

  // --- change orders --------------------------------------------------------

  async order(name: string): Promise<Order> {
    const order = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name },
      [this.designId],
      this.user.id,
    )
    const link = takeFirst(
      await this.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, order.id!)),
    )
    if (!link.branchId) throw new Error('change-order branch missing')
    return { id: order.id!, branchId: link.branchId }
  }

  /** Check items out to an order, which gives it its own copy of each. */
  async open(order: Order, ...names: Array<string>): Promise<void> {
    for (const name of names) {
      await ChangeOrderService.checkoutItem(
        order.id,
        await this.onMain(name),
        this.user.id,
      )
    }
  }

  /** Take the edit lock on an order's branch, which gives it its own row. */
  async lock(order: Order, name: string): Promise<void> {
    await CheckoutService.checkout(
      { branchId: order.branchId, itemMasterId: this.item(name).masterId },
      this.user.id,
    )
  }

  /** Take it as it was taken when a checkout left the branch on main's row. */
  async lockShared(order: Order, name: string): Promise<void> {
    await checkOutShared(order.branchId, this.item(name), this.user.id)
  }

  async edit(
    order: Order,
    name: string,
    changes: Partial<Part>,
  ): Promise<void> {
    await ItemService.update<Part>(
      await this.on(order, name),
      changes,
      this.user.id,
    )
  }

  async release(order: Order): Promise<void> {
    await ChangeOrderMergeService.merge(order.id, this.user.id)
  }

  // --- lines ----------------------------------------------------------------

  /** Add a line to main's row, which only an unreleased design allows. */
  async addOnMain(parent: string, line: Line): Promise<void> {
    await this.addTo(this.item(parent).id, this.item(line.to).id, line)
  }

  /** Add a line to the order's own copy, naming main's version of the child. */
  async add(order: Order, parent: string, line: Line): Promise<void> {
    await this.addTo(
      await this.on(order, parent),
      await this.onMain(line.to),
      line,
    )
  }

  /** The same, naming the order's own copy of the child. */
  async addOwn(order: Order, parent: string, line: Line): Promise<void> {
    await this.addTo(
      await this.on(order, parent),
      await this.on(order, line.to),
      line,
    )
  }

  private async addTo(
    parentId: string,
    childId: string,
    line: Line,
  ): Promise<void> {
    const { to: _to, type = 'BOM', ...values } = line
    await ItemRelationshipService.addRelationship(
      parentId,
      childId,
      type,
      this.user.id,
      values,
    )
  }

  async change(
    order: Order,
    parent: string,
    line: LineKey,
    changes: Parameters<typeof ItemRelationshipService.updateRelationship>[2],
  ): Promise<void> {
    await ItemRelationshipService.updateRelationship(
      (await this.find(await this.on(order, parent), line)).id,
      this.user.id,
      changes,
    )
  }

  async remove(order: Order, parent: string, line: LineKey): Promise<void> {
    await ItemRelationshipService.removeRelationship(
      (await this.find(await this.on(order, parent), line)).id,
      this.user.id,
    )
  }

  // --- taking in what main released -----------------------------------------

  async rebase(
    order: Order,
    name: string,
    resolutions?: Record<string, unknown>,
  ) {
    return ConflictDetectionService.rebaseItem(
      (await this.rowOn(order.branchId, name)).id,
      await this.onMain(name),
      this.user.id,
      resolutions,
    )
  }

  async pull(order: Order, name: string) {
    return ConflictDetectionService.pullChangesFromMain(
      (await this.rowOn(order.branchId, name)).id,
      await this.onMain(name),
      this.user.id,
    )
  }

  // --- reading back ---------------------------------------------------------

  item(name: string): Item {
    const item = this.made.get(name)
    if (!item) throw new Error(`No item was made as "${name}"`)
    return item
  }

  async rowOn(branchId: string, name: string) {
    const row = takeFirst(
      await this.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, this.item(name).masterId),
          ),
        ),
    )
    if (!row.currentItemId) throw new Error(`${name} has no current version`)
    return { ...row, currentItemId: row.currentItemId }
  }

  /** The version of an item an order holds. */
  async on(order: Order, name: string): Promise<string> {
    return (await this.rowOn(order.branchId, name)).currentItemId
  }

  /** The version of an item main holds. */
  async onMain(name: string): Promise<string> {
    return (await this.rowOn(this.mainBranchId, name)).currentItemId
  }

  async rows(itemId: string): Promise<Array<LineRow>> {
    return this.db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.sourceId, itemId))
      .orderBy(asc(itemRelationships.id))
  }

  /** The lines of one version, each as a string, in a stable order. */
  async lines(itemId: string): Promise<Array<string>> {
    const rows = await this.rows(itemId)
    const names = await this.namesOf(rows.map((row) => row.targetId))
    return rows
      .map((row) =>
        describeLine(names.get(row.targetId) ?? row.targetId, {
          type: row.relationshipType,
          quantity: row.quantity,
          findNumber: row.findNumber,
          referenceDesignator: row.referenceDesignator,
          option: row.option,
          targetMakeCode: row.targetMakeCode,
          metadata: row.metadata,
        }),
      )
      .sort()
  }

  async linesOn(order: Order, name: string): Promise<Array<string>> {
    return this.lines(await this.on(order, name))
  }

  async linesOnMain(name: string): Promise<Array<string>> {
    return this.lines(await this.onMain(name))
  }

  private async find(itemId: string, line: LineKey): Promise<LineRow> {
    const wanted = {
      ...line,
      type: line.type ?? 'BOM',
    }
    const candidates = await this.rows(itemId)
    const names = await this.namesOf(candidates.map((row) => row.targetId))
    const found = candidates.filter(
      (row) =>
        names.get(row.targetId) === wanted.to &&
        row.relationshipType === wanted.type &&
        (row.referenceDesignator ?? undefined) === wanted.referenceDesignator &&
        (row.targetMakeCode ?? undefined) === wanted.targetMakeCode &&
        JSON.stringify(row.option ?? null) ===
          JSON.stringify(wanted.option ?? null),
    )
    if (found.length !== 1) {
      throw new Error(`${found.length} lines match ${JSON.stringify(line)}`)
    }
    return takeFirst(found)
  }

  /** Version id to the name its item was made under. */
  private async namesOf(ids: Array<string>): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map()
    const byMaster = new Map(
      [...this.made].map(([name, { masterId }]) => [masterId, name]),
    )
    const versions = await this.db
      .select({ id: items.id, masterId: items.masterId })
      .from(items)
      .where(inArray(items.id, ids))
    return new Map(
      versions.map(({ id, masterId }) => [id, byMaster.get(masterId) ?? id]),
    )
  }

  /**
   * Unique to the design, and without a digit in it: a test that looks for a
   * quantity in a conflict must not find it in an item number.
   */
  private numberOf(name: string): string {
    const suffix = [...this.designId.slice(0, 8)]
      .map((digit) => 'ABCDEFGHIJKLMNOP'.charAt(parseInt(digit, 16)))
      .join('')
    return `${name}-${suffix}`
  }
}

/** `BOM BOLT, qty 5, at R1, find 10`. Null and absent read the same. */
export function describeLine(
  to: string,
  line: {
    type?: string
    quantity?: string | null
    findNumber?: number | null
    referenceDesignator?: string | null
    option?: OptionCondition | null
    targetMakeCode?: string | null
    metadata?: unknown
  },
): string {
  const metadata = userMetadataOf(line.metadata)
  return [
    `${line.type ?? 'BOM'} ${to}`,
    line.quantity && `qty ${Number(line.quantity)}`,
    line.referenceDesignator && `at ${line.referenceDesignator}`,
    line.option && `if ${formatOptionText(line.option)}`,
    line.targetMakeCode && `as ${line.targetMakeCode}`,
    line.findNumber && `find ${line.findNumber}`,
    metadata && `with ${JSON.stringify(metadata)}`,
  ]
    .filter(Boolean)
    .join(', ')
}
