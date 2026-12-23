// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A design that takes its parts from another one, a change order at a time.
 *
 * Every step is the one a person takes, through the service that owns it: the
 * parts and their structure are made in a library, and a change order brings an
 * assembly in with everything beneath it. A part goes by its number, which is
 * the same in both designs, and a structure reads as text, so a failure says
 * which part is wrong instead of printing ids.
 */

import { and, eq, inArray } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { Part } from '@cascadia/commons/items/types/part'
import type * as schema from '@/db/schema'
import type { TransactionClient } from '@/db'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  itemRelationships,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { UsageService } from '@/services/UsageService'

type Db = PostgresJsDatabase<typeof schema> | TransactionClient
type ItemRow = typeof items.$inferSelect

export interface Order {
  id: string
  branchId: string
}

export class SharedParts {
  private readonly defined = new Map<string, { id: string; masterId: string }>()

  /** `db` is asked for each time: a test's transaction replaces it. */
  constructor(
    private readonly database: () => Db,
    private readonly scope: {
      userId: string
      /** Where the parts are made. */
      libraryId: string
      /** Where they are used. */
      designId: string
    },
  ) {}

  // --- the library ----------------------------------------------------------

  async define(
    number: string,
    children: Array<string> = [],
    values: Partial<Part> = {},
  ): Promise<void> {
    const made = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        partType: 'Manufacture',
        name: number,
        ...values,
        designId: this.scope.libraryId,
        itemNumber: number,
        revision: '-',
      },
      this.scope.userId,
    )
    this.defined.set(number, { id: made.id!, masterId: made.masterId! })
    for (const child of children) {
      await ItemRelationshipService.addRelationship(
        made.id!,
        this.definition(child).id,
        'BOM',
        this.scope.userId,
        { quantity: '2' },
      )
    }
  }

  definition(number: string): { id: string; masterId: string } {
    const found = this.defined.get(number)
    if (!found) throw new Error(`${number} is not in the library`)
    return found
  }

  // --- change orders --------------------------------------------------------

  async order(name: string): Promise<Order> {
    const order = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name },
      [this.scope.designId],
      this.scope.userId,
    )
    const { branchId } = takeFirst(
      await this.database()
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, order.id!)),
    )
    if (!branchId) throw new Error('change-order branch missing')
    return { id: order.id!, branchId }
  }

  /** Bring a part of the library into the design, with all beneath it. */
  async bringIn(order: Order, ...numbers: Array<string>): Promise<void> {
    for (const number of numbers) {
      await UsageService.createUsageSubtree(
        {
          rootItemId: this.definition(number).id,
          targetDesignId: this.scope.designId,
          branchId: order.branchId,
        },
        this.scope.userId,
      )
    }
  }

  /** A change order that brings these in. */
  async orderWith(name: string, ...numbers: Array<string>): Promise<Order> {
    const order = await this.order(name)
    await this.bringIn(order, ...numbers)
    return order
  }

  async release(order: Order): Promise<void> {
    await ChangeOrderMergeService.merge(order.id, this.scope.userId)
  }

  // --- reading back ---------------------------------------------------------

  /** The order's own copy of a part. */
  async copyOn(order: Order, number: string): Promise<ItemRow> {
    return takeFirst(
      (
        await this.database()
          .select({ item: items })
          .from(branchItems)
          .innerJoin(items, eq(items.id, branchItems.currentItemId))
          .where(
            and(
              eq(branchItems.branchId, order.branchId),
              eq(items.itemNumber, number),
            ),
          )
      ).map((row) => row.item),
    )
  }

  /** The parts main holds, each as "SCREW A Released". */
  async main(): Promise<Array<string>> {
    return (await this.mainRows())
      .map((item) => `${item.itemNumber} ${item.revision} ${item.state}`)
      .sort()
  }

  async onMain(number: string): Promise<ItemRow> {
    const rows = (await this.mainRows()).filter(
      (item) => item.itemNumber === number,
    )
    if (rows.length !== 1) throw new Error(`Main has ${rows.length} ${number}`)
    return rows[0]!
  }

  private async mainRows(): Promise<Array<ItemRow>> {
    const rows = await this.database()
      .select({ item: items })
      .from(branchItems)
      .innerJoin(branches, eq(branches.id, branchItems.branchId))
      .innerJoin(items, eq(items.id, branchItems.currentItemId))
      .where(
        and(
          eq(branches.designId, this.scope.designId),
          eq(branches.branchType, 'main'),
          eq(items.isDeleted, false),
        ),
      )
    return rows.map((row) => row.item)
  }

  /** The lines of one version, each as "2 x SCREW A". */
  async lines(itemId: string): Promise<Array<string>> {
    const rows = await this.database()
      .select({
        quantity: itemRelationships.quantity,
        number: items.itemNumber,
        revision: items.revision,
        isDeleted: items.isDeleted,
      })
      .from(itemRelationships)
      .innerJoin(items, eq(items.id, itemRelationships.targetId))
      .where(eq(itemRelationships.sourceId, itemId))
    return rows
      .map(
        (row) =>
          `${Number(row.quantity)} x ${row.number} ${row.revision}` +
          (row.isDeleted ? ' (deleted)' : ''),
      )
      .sort()
  }

  async linesOnMain(number: string): Promise<Array<string>> {
    return this.lines((await this.onMain(number)).id)
  }

  /**
   * The lines of anything still in use in the design whose child is not: a
   * discarded copy, or a draft where main is concerned.
   */
  async brokenLines(): Promise<Array<string>> {
    const child = alias(items, 'child')
    const rows = await this.database()
      .select({
        parent: items.itemNumber,
        parentId: items.id,
        child: child.itemNumber,
        revision: child.revision,
        isDeleted: child.isDeleted,
      })
      .from(itemRelationships)
      .innerJoin(items, eq(items.id, itemRelationships.sourceId))
      .innerJoin(child, eq(child.id, itemRelationships.targetId))
      .where(
        and(
          eq(items.designId, this.scope.designId),
          eq(items.isDeleted, false),
        ),
      )
    const onMain = new Set((await this.mainRows()).map((item) => item.id))
    const current = await this.database()
      .select({ id: branchItems.currentItemId })
      .from(branchItems)
      .innerJoin(branches, eq(branches.id, branchItems.branchId))
      .where(
        and(
          eq(branches.designId, this.scope.designId),
          eq(branches.isArchived, false),
        ),
      )
    const inUse = new Set(current.map((row) => row.id))
    return rows
      .filter(
        (row) =>
          inUse.has(row.parentId) &&
          (row.isDeleted ||
            (onMain.has(row.parentId) && row.revision.startsWith('-'))),
      )
      .map((row) => `${row.parent} names ${row.child} ${row.revision}`)
  }

  /** What an order lists, each as "SCREW A Released". */
  async listed(order: Order): Promise<Array<string>> {
    const rows = await this.database()
      .select({ item: items })
      .from(changeOrderAffectedItems)
      .innerJoin(items, eq(items.id, changeOrderAffectedItems.affectedItemId))
      .where(eq(changeOrderAffectedItems.changeOrderId, order.id))
    return rows
      .map(
        ({ item }) =>
          `${item.itemNumber} ${item.revision} ${item.state}` +
          (item.isDeleted ? ' (deleted)' : ''),
      )
      .sort()
  }

  /** Whether each of these orders has been merged, and its branch closed. */
  async finished(...orders: Array<Order>): Promise<Array<boolean>> {
    const rows = await this.database()
      .select({
        branchId: branches.id,
        isArchived: branches.isArchived,
        mergeStatus: changeOrderDesigns.mergeStatus,
      })
      .from(branches)
      .innerJoin(
        changeOrderDesigns,
        eq(changeOrderDesigns.branchId, branches.id),
      )
      .where(
        inArray(
          branches.id,
          orders.map((order) => order.branchId),
        ),
      )
    return orders.map(({ branchId }) =>
      rows.some(
        (row) =>
          row.branchId === branchId &&
          row.isArchived === true &&
          row.mergeStatus === 'merged',
      ),
    )
  }
}
