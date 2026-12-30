// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { randomUUID } from 'node:crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db, withTx } from '../db'
import { notDeleted, notWorkingRevision } from '../db/filters'
import { itemRelationships, items } from '../db/schema/items'
import { branchItems } from '../db/schema/versioning'
import { designs } from '../db/schema/designs'
import {
  ITEM_CREATED,
  RELATIONSHIP_ADDED,
  RELATIONSHIP_REMOVED,
  publishDomainEvent,
} from '../events'
import { openableItems } from '../auth/access'
import {
  AlreadyExistsError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors'
import { UNIQUE_VIOLATION, asPostgresError, constraintOf } from '../errors/pg'
import { ChangeOrderService } from '../items/services/ChangeOrderService'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { draftsNamed, holdContent, holdWorkflow } from '../items/hold-content'
import { getTypeHandler } from '../items/type-handlers'
import { extensionRowCopy } from '../items/type-handlers/copy'
import { publishStructureEdges } from '../items/structure-events'
import { CrossDesignReferenceService } from './CrossDesignReferenceService'
import { LifecycleService } from './LifecycleService'
import { RevisionService } from './RevisionService'
import { ThreadCacheService } from './ThreadCacheService'
import {
  assertTakesNewItems,
  holdTarget,
  itemsOnTarget,
  requireWritableLine,
  resolveStructureTarget,
} from './design-structure-writes'
import { assertNoForeignDraft, ownersOn } from './foreign-drafts'
import { freeWorkingRevision } from './working-copy'
import type { StructureTarget } from './design-structure-writes'
import type { JudgedContent } from '../items/hold-content'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import '../items/type-handlers/init'
import { takeFirst } from '@/db/take-first'

/**
 * Transaction client type for database operations
 */
type TransactionClient = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Field inheritance mode for Definition/Usage pattern
 */
export type InheritanceMode =
  | 'inherit' // Value comes from definition at query time
  | 'copy' // Value copied from definition at creation, can diverge
  | 'usage-only' // Field only exists on usage, no inheritance

/**
 * Configuration for how fields are inherited for a specific item type
 */
export interface FieldInheritanceConfig {
  fieldName: string
  mode: InheritanceMode
}

/**
 * Full inheritance configuration for an item type
 */
export interface ItemTypeInheritanceConfig {
  itemType: string
  fields: Array<FieldInheritanceConfig>
}

/**
 * Input for creating a usage item
 */
export interface CreateUsageInput {
  /** ID of the definition item (or usage that will be resolved to its definition) */
  definitionId: string
  /** Target design where the usage will be created */
  targetDesignId: string
  /** Optional field overrides for the new usage */
  overrides?: {
    itemNumber?: string
    name?: string
    /** Type-specific overrides (parts, documents, requirements, etc.) */
    typeSpecific?: Record<string, unknown>
  }
  /**
   * Whether the usage is a top-level part of the design's structure. A
   * subtree copy names its root true and its children false; a caller that
   * says nothing gets the definition's own designation.
   */
  inDesignStructure?: boolean
  /**
   * The branch the usage is born on, when that is not main. Carried as the
   * context of its `item.created`, so a consumer can tell a branch-born master
   * from a main-born one, and written under the branch's working revision, so
   * two branches can each copy the same part; tracking the usage on the branch
   * stays the caller's write.
   */
  branchId?: string
  /**
   * The state the usage starts in: its lifecycle's initial one. Looked up when
   * left out, which a caller already inside a transaction does before it.
   */
  state?: string
  /**
   * What the usage is made from. Settled for this user when left out, and that
   * too is asked before a transaction rather than inside one.
   */
  source?: UsageSource
}

/** What a usage of an item is made from. */
export interface UsageSource {
  /** What the usage is a usage of: the item, or what the item is a usage of. */
  definition: typeof items.$inferSelect
  /** The row whose fields it takes. See `UsageService.sourcesOf`. */
  fields: typeof items.$inferSelect
}

/**
 * Result of creating a usage item
 */
export interface CreateUsageResult {
  /** The newly created usage item */
  usage: typeof items.$inferSelect
  /** The resolved definition item */
  definition: typeof items.$inferSelect
  /** Type-specific data that was copied/inherited */
  typeData: Record<string, unknown> | null
}

/**
 * Resolved usage item with inherited values merged from definition
 */
export interface ResolvedUsageItem extends BaseItem {
  /** The definition this usage references */
  definitionId: string
  /** Whether each field was inherited or is a local override */
  fieldSources?: Record<string, 'inherited' | 'local'>
}

type ItemRow = typeof items.$inferSelect
type Line = typeof itemRelationships.$inferSelect

export interface CopyOptions {
  /**
   * Called with every item a usage would be made of, before any of them is
   * written; throwing refuses the copy. A usage carries the item's fields into
   * the target design, so the copy is a read of each item and a creation of
   * one of its type, and this is where the caller charges both. What lies
   * behind an item that is a usage itself is not the caller's to charge: it is
   * read only for someone who may open it (`UsageService.sourcesOf`).
   */
  authorize?: (originals: Array<ItemRow>) => Promise<void>
}

export interface CopyResult {
  items: Array<ItemRow>
  relationshipsCreated: number
}

/** A copy into a design, checked and ready to write. */
interface CopyPlan {
  target: StructureTarget
  /** Every item the copy names: those to copy, and those already here. */
  named: Array<ItemRow>
  /** The items to make a usage of. */
  originals: Array<ItemRow>
  /** … and what each usage is made from. */
  sources: Map<string, UsageSource>
  /** The usages the design already has of the items named. */
  existing: Map<string, ItemRow>
  /** The originals' BOM lines. */
  lines: Array<Line>
  suffixItemNumber?: boolean
  changeDescription?: string
  /** What the copies' item numbers end in, '' for nothing. */
  suffix: string
  initialStates: Map<string, string>
  /** The original whose usage is a top-level part, if one is. */
  topLevelId: string | null
  reference?: { id: string; branchId: string | null } | null
  repoint?: { line: Line; parent: JudgedContent; toItemId: string } | null
}

/** An item number is given out once per revision, design and type. */
const ITEM_NUMBER_UNIQUE =
  'items_item_number_revision_design_id_item_type_unique'

/** The constraint a failed write broke, when that is what failed it. */
function constraintBroken(error: unknown): string | undefined {
  const driverError = asPostgresError(error)
  return driverError?.code === UNIQUE_VIOLATION
    ? constraintOf(driverError)
    : undefined
}

/**
 * SysML type mapping for definition/usage pattern
 */
interface SysmlTypeMapping {
  definition: string
  usage: string
}

/**
 * UsageService - Centralized service for SysML v2 Definition/Usage pattern
 *
 * Implements the SysML v2 Definition/Usage pattern where:
 * - Definitions are canonical items (typically in Library designs)
 * - Usages reference definitions and can have local overrides
 *
 * Key features:
 * - Automatic sysmlType assignment based on usageOf field
 * - Hybrid value inheritance (some fields inherited at query time, others copied)
 * - Definition resolution (follows usageOf chain to find canonical definition)
 */
export class UsageService {
  /**
   * SysML type mappings for each Cascadia item type
   */
  private static readonly SYSML_TYPE_MAP: Record<string, SysmlTypeMapping> = {
    Part: { definition: 'PartDefinition', usage: 'PartUsage' },
    Document: { definition: 'ItemDefinition', usage: 'ItemUsage' },
    Task: { definition: 'ActionDefinition', usage: 'ActionUsage' },
  }

  /**
   * Inheritance configuration for Part fields
   */
  private static readonly PART_INHERITANCE: ItemTypeInheritanceConfig = {
    itemType: 'Part',
    fields: [
      { fieldName: 'description', mode: 'inherit' },
      { fieldName: 'material', mode: 'inherit' },
      { fieldName: 'weight', mode: 'inherit' },
      { fieldName: 'weightUnit', mode: 'inherit' },
      // Tracking policy (none | lot | serial) is a property of the part, not
      // of where it is used, so it follows the definition like its material.
      { fieldName: 'trackingMode', mode: 'inherit' },
      { fieldName: 'partType', mode: 'copy' },
      { fieldName: 'cost', mode: 'copy' },
      { fieldName: 'costCurrency', mode: 'copy' },
      { fieldName: 'leadTimeDays', mode: 'copy' },
    ],
  }

  /**
   * Inheritance configuration for Document fields
   * All fields are inherited (same file reference)
   */
  private static readonly DOCUMENT_INHERITANCE: ItemTypeInheritanceConfig = {
    itemType: 'Document',
    fields: [
      { fieldName: 'description', mode: 'inherit' },
      { fieldName: 'fileId', mode: 'inherit' },
      { fieldName: 'fileName', mode: 'inherit' },
      { fieldName: 'fileSize', mode: 'inherit' },
      { fieldName: 'mimeType', mode: 'inherit' },
      { fieldName: 'storagePath', mode: 'inherit' },
    ],
  }

  /**
   * Inheritance configuration for Task fields
   */
  private static readonly TASK_INHERITANCE: ItemTypeInheritanceConfig = {
    itemType: 'Task',
    fields: [
      { fieldName: 'description', mode: 'inherit' },
      { fieldName: 'programId', mode: 'usage-only' },
      { fieldName: 'parentTaskId', mode: 'usage-only' },
      { fieldName: 'assignee', mode: 'usage-only' },
      { fieldName: 'priority', mode: 'copy' },
      { fieldName: 'dueDate', mode: 'usage-only' },
      { fieldName: 'estimatedHours', mode: 'copy' },
      { fieldName: 'actualHours', mode: 'usage-only' },
      { fieldName: 'tags', mode: 'copy' },
    ],
  }

  // ============================================================================
  // Core Creation Methods
  // ============================================================================

  /**
   * Create a usage item that references a definition.
   *
   * @param input - The creation input
   * @param userId - The user creating the usage
   * @param tx - Optional transaction client
   * @returns The created usage with its resolved definition
   */
  static async createUsage(
    input: CreateUsageInput,
    userId: string,
    tx?: TransactionClient,
  ): Promise<CreateUsageResult> {
    // 1. What the usage is of, and which row it takes its fields from
    const { definition, fields } =
      input.source ??
      (await this.sourcesOfIds([input.definitionId], userId, tx)).get(
        input.definitionId,
      )!
    const state =
      input.state ??
      (await LifecycleService.getInitialStateId(definition.itemType))

    return withTx(tx, async (client) => {
      // 2. Get inheritance config for item type
      const inheritConfig = this.getInheritanceConfig(definition.itemType)

      // 3. Determine the sysmlType for the new usage
      const sysmlType = this.getSysmlType(definition.itemType, true)

      // 4. Build usage item data
      const usageData = {
        masterId: randomUUID(),
        designId: input.targetDesignId,
        usageOf: definition.id, // Always point to resolved definition
        itemNumber: input.overrides?.itemNumber ?? fields.itemNumber,
        // Fresh start for usage
        revision: this.startingRevision(input.branchId),
        itemType: definition.itemType,
        name: input.overrides?.name ?? fields.name,
        state,
        sysmlType: sysmlType,
        metamodel: fields.metamodel ?? 'cascadia',
        isCurrent: true,
        // The caller says whether the usage is a top-level part of the design
        // it lands in; absent that, it stands where the copied item stands.
        inDesignStructure: input.inDesignStructure ?? fields.inDesignStructure,
        attributes: fields.attributes,
        createdBy: userId,
        modifiedBy: userId,
      }

      // 5. Insert usage item
      const usage = takeFirst(
        await client.insert(items).values(usageData).returning(),
      )

      // 6. Copy type-specific data (respecting inherit vs copy config)
      const typeData = await this.copyTypeSpecificData(
        client,
        fields,
        usage.id,
        inheritConfig,
        input.overrides?.typeSpecific,
      )

      // 7. A usage is a new master, announced the way every other new master
      // is — `ItemService.create`, `createOnBranch`. This was the one creation
      // path that said nothing, so a subtree pulled into a design reached no
      // consumer at all. In the transaction that inserts it: the caller's when
      // there is one, its own otherwise.
      await publishDomainEvent(client, ITEM_CREATED, {
        actorId: userId,
        subject: { id: usage.id, masterId: usage.masterId },
        context: {
          designId: usage.designId ?? undefined,
          branchId: input.branchId,
        },
        payload: {
          itemId: usage.id,
          masterId: usage.masterId,
          itemType: usage.itemType,
          itemNumber: usage.itemNumber,
          name: usage.name,
          designId: usage.designId,
          state: usage.state,
          revision: usage.revision,
        },
      })

      // The definition's thread gains a usage, and the usage's begins.
      ThreadCacheService.invalidateForItemsSoon([definition.id, usage.id])

      return { usage, definition, typeData }
    })
  }

  /**
   * Create multiple usage items in a batch (more efficient for bulk operations)
   *
   * @param inputs - Array of creation inputs
   * @param userId - The user creating the usages
   * @param tx - Optional transaction client
   * @returns Array of created usages with their resolved definitions
   */
  static async createUsagesBatch(
    inputs: Array<CreateUsageInput>,
    userId: string,
    tx?: TransactionClient,
  ): Promise<Array<CreateUsageResult>> {
    // What each usage is made from, and the state it starts in, are looked up
    // ahead of the transaction
    const sources = await this.sourcesOfIds(
      inputs.filter((input) => !input.source).map((i) => i.definitionId),
      userId,
      tx,
    )
    const prepared: Array<CreateUsageInput> = []
    for (const input of inputs) {
      const source = input.source ?? sources.get(input.definitionId)!
      const state =
        input.state ??
        (await LifecycleService.getInitialStateId(source.definition.itemType))
      prepared.push({ ...input, source, state })
    }

    return withTx(tx, async (client) => {
      const results: Array<CreateUsageResult> = []
      for (const input of prepared) {
        results.push(await this.createUsage(input, userId, client))
      }
      return results
    })
  }

  /** The revision a usage is born under: unreleased, on main or on a branch. */
  private static startingRevision(branchId?: string): string {
    return branchId
      ? RevisionService.getWorkingRevision(branchId)
      : RevisionService.getUnreleasedRevision()
  }

  /**
   * What a usage made of each of these items by this user is made from.
   *
   * It stands for the item's definition either way, so that everything used
   * from one definition can be found as such. Its fields are the definition's
   * as they are now — but copying them is a read of the definition, and an
   * item that is itself a usage may stand for one in a program this user
   * cannot open. To them the item is what it says itself, and so is its copy.
   *
   * The one place that decides it, for every way of making a usage. An item
   * whose definition no longer exists has no source, and cannot be used again.
   */
  private static async sourcesOf(
    named: Array<ItemRow>,
    userId: string,
    client: TransactionClient | typeof db = db,
  ): Promise<Map<string, UsageSource>> {
    const definitions = await this.definitionsOf(named, client)
    const behind = new Map(
      [...definitions]
        .filter(([itemId, definition]) => definition.id !== itemId)
        .map(([, definition]) => [definition.id, definition]),
    )
    const openable =
      behind.size > 0
        ? await openableItems(userId, behind.values())
        : new Set<string>()

    const sources = new Map<string, UsageSource>()
    for (const item of named) {
      const definition = definitions.get(item.id)
      if (!definition) throw new NotFoundError('Definition', item.id)
      sources.set(item.id, {
        definition,
        fields: openable.has(definition.id) ? definition : item,
      })
    }
    return sources
  }

  /** `sourcesOf`, for items known by id. */
  private static async sourcesOfIds(
    itemIds: Array<string>,
    userId: string,
    client: TransactionClient | typeof db = db,
  ): Promise<Map<string, UsageSource>> {
    const rows = await this.requireItems(itemIds, 'Definition', client)
    return this.sourcesOf(rows, userId, client)
  }

  // ============================================================================
  // Definition Resolution
  // ============================================================================

  /**
   * Resolve the canonical definition for an item.
   * If the item is a usage, follows the usageOf chain to find the definition.
   * If the item is already a definition, returns it directly.
   *
   * @param itemId - The item ID to resolve
   * @param client - Optional transaction client
   * @returns The resolved definition item or null if not found
   */
  static async resolveDefinition(
    itemId: string,
    client?: TransactionClient,
  ): Promise<typeof items.$inferSelect | null> {
    const [item] = await (client ?? db)
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), notDeleted()))
      .limit(1)
    if (!item) return null
    return (await this.definitionsOf([item], client)).get(item.id) ?? null
  }

  /**
   * The canonical definition of each of these items, by the item's id: the
   * item itself, or the end of its `usageOf` chain. An item whose chain leads
   * to nothing — to a deleted item, or back to itself — is absent.
   */
  private static async definitionsOf(
    rows: Array<ItemRow>,
    client: TransactionClient | typeof db = db,
  ): Promise<Map<string, ItemRow>> {
    const known = new Map<string, ItemRow>()
    let found = rows.filter((row) => !row.isDeleted)
    while (found.length > 0) {
      for (const row of found) known.set(row.id, row)
      const behind = new Set(found.flatMap((row) => row.usageOf ?? []))
      const wanted = [...behind].filter((id) => !known.has(id))
      found =
        wanted.length > 0
          ? await client
              .select()
              .from(items)
              .where(and(inArray(items.id, wanted), notDeleted()))
          : []
    }

    const definitions = new Map<string, ItemRow>()
    for (const { id } of rows) {
      const passed = new Set<string>()
      let at = known.get(id)
      while (at?.usageOf && !passed.has(at.id)) {
        passed.add(at.id)
        at = known.get(at.usageOf)
      }
      if (at && !at.usageOf) definitions.set(id, at)
    }
    return definitions
  }

  // ============================================================================
  // Query Methods with Inheritance
  // ============================================================================

  /**
   * Get a usage item with inherited values merged from its definition.
   *
   * Fields with 'inherit' mode will show the definition's value.
   * Fields with 'copy' or 'usage-only' mode will show the usage's value.
   *
   * @param usageId - The usage item ID
   * @returns The resolved usage item with merged values or null if not found
   */
  static async getUsageWithInheritance(
    usageId: string,
  ): Promise<ResolvedUsageItem | null> {
    // Get the usage item
    const [usage] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, usageId), notDeleted()))
      .limit(1)

    if (!usage) {
      return null
    }

    // If not a usage, return as-is
    if (!usage.usageOf) {
      const typeData = await this.getTypeSpecificData(usage.itemType, usage.id)
      return {
        ...usage,
        ...typeData,
        definitionId: usage.id, // Self-referential for definitions
      } as ResolvedUsageItem
    }

    // Get the definition
    const definition = await this.resolveDefinition(usage.usageOf)
    if (!definition) {
      // Definition not found, return usage with its own values
      const typeData = await this.getTypeSpecificData(usage.itemType, usage.id)
      return {
        ...usage,
        ...typeData,
        definitionId: usage.usageOf,
      } as ResolvedUsageItem
    }

    // Get inheritance config
    const inheritConfig = this.getInheritanceConfig(usage.itemType)

    // Get type-specific data for both usage and definition
    const usageTypeData = await this.getTypeSpecificData(
      usage.itemType,
      usage.id,
    )
    const defTypeData = await this.getTypeSpecificData(
      definition.itemType,
      definition.id,
    )

    // Merge values based on inheritance config
    const mergedTypeData: Record<string, unknown> = {}
    const fieldSources: Record<string, 'inherited' | 'local'> = {}

    for (const fieldConfig of inheritConfig.fields) {
      const usageValue = usageTypeData?.[fieldConfig.fieldName]
      const defValue = defTypeData?.[fieldConfig.fieldName]

      if (fieldConfig.mode === 'inherit') {
        // Use definition value (inherited)
        mergedTypeData[fieldConfig.fieldName] = defValue
        fieldSources[fieldConfig.fieldName] = 'inherited'
      } else {
        // Use usage value (copy or usage-only)
        mergedTypeData[fieldConfig.fieldName] = usageValue
        fieldSources[fieldConfig.fieldName] = 'local'
      }
    }

    return {
      ...usage,
      ...mergedTypeData,
      definitionId: definition.id,
      fieldSources,
    } as ResolvedUsageItem
  }

  /**
   * Get the count of usages for a definition.
   *
   * @param definitionId - The definition item ID
   * @returns The usage count
   */
  static async getUsageCount(definitionId: string): Promise<number> {
    // Resolve to the canonical definition first
    const definition = await this.resolveDefinition(definitionId)
    if (!definition) {
      return 0
    }

    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(items)
      .where(and(eq(items.usageOf, definition.id), notDeleted()))

    return Number(result!.count)
  }

  /**
   * The usage of a definition a design already has, read on main or on one of
   * its branches: main's or that branch's own, never one another branch added.
   */
  static async findUsageInDesign(
    definitionId: string,
    designId: string,
    branchId?: string | null,
  ): Promise<typeof items.$inferSelect | null> {
    const target = await resolveStructureTarget(designId, branchId)
    const [item] = await db
      .select()
      .from(items)
      .where(eq(items.id, definitionId))
    if (!item) return null
    return (await this.usagesOnTarget(target, [item])).get(item.id) ?? null
  }

  /** The same for several items at once, by the item's id. */
  private static async usagesOnTarget(
    target: StructureTarget,
    named: Array<ItemRow>,
    client: TransactionClient | typeof db = db,
  ): Promise<Map<string, ItemRow>> {
    const definitions = await this.definitionsOf(named, client)
    if (definitions.size === 0) return new Map()
    const usages = await client
      .select()
      .from(items)
      .where(
        and(
          inArray(
            items.usageOf,
            [...definitions.values()].map((definition) => definition.id),
          ),
          eq(items.designId, target.designId),
          notDeleted(),
        ),
      )
      // The same one every time, where a design has several of one definition
      .orderBy(items.createdAt, items.id)
    const read = await itemsOnTarget(target, usages, client)

    const byDefinition = new Map<string, ItemRow>()
    for (const { usageOf, masterId } of usages) {
      const row = read.get(masterId)
      if (row && !byDefinition.has(usageOf!)) byDefinition.set(usageOf!, row)
    }
    return new Map(
      [...definitions].flatMap(([itemId, definition]) => {
        const usage = byDefinition.get(definition.id)
        return usage ? [[itemId, usage] as const] : []
      }),
    )
  }

  /**
   * Copy an item and its BOM subtree into a target design as usages.
   *
   * The multi-entity write behind POST /designs/:id/items (usage_copy mode),
   * extracted from the route (DESIGNS-1). Within the subtree: a definition the
   * target design already has a usage of is reused as it stands, its own lines
   * included, rather than duplicated; BOM edges whose two ends both live in
   * the subtree are remapped onto the new usage ids.
   *
   * With a `branchId` the copies are new content of that branch, listed on its
   * change order; otherwise they land on the design's main.
   */
  static async createUsageSubtree(
    input: {
      rootItemId: string
      targetDesignId: string
      suffixItemNumber?: boolean
      branchId?: string
      /** What the change order says about each copy, when it lists them. */
      changeDescription?: string
    },
    userId: string,
    options: CopyOptions = {},
  ): Promise<CopyResult> {
    const { rootItemId, targetDesignId, branchId } = input
    const target = await resolveStructureTarget(targetDesignId, branchId)
    const root = await this.requireItems([rootItemId])

    // A root already present in the target design is a caller mistake, not a
    // reuse case — reusing it would silently no-op the whole copy.
    if ((await this.usagesOnTarget(target, root)).size > 0) {
      throw new ValidationError(
        `A usage of ${root[0]!.itemNumber} already exists in this design`,
      )
    }

    // Step 1: collect the BOM subtree, a level at a time, down to what is
    // already here.
    const named: Array<ItemRow> = []
    const existing = new Map<string, ItemRow>()
    const lines: Array<Line> = []
    const visited = new Set([rootItemId])
    let level = root
    while (level.length > 0) {
      named.push(...level)
      for (const [itemId, usage] of await this.usagesOnTarget(target, level)) {
        existing.set(itemId, usage)
      }
      const levelLines = await this.bomLinesOf(
        level.filter((item) => !existing.has(item.id)).map((item) => item.id),
      )
      lines.push(...levelLines)

      const below = [...new Set(levelLines.map((line) => line.targetId))]
      const wanted = below.filter((itemId) => !visited.has(itemId))
      for (const itemId of wanted) visited.add(itemId)
      level =
        wanted.length > 0
          ? await db.select().from(items).where(inArray(items.id, wanted))
          : []
    }

    return this.writeCopies(
      await this.planCopies(
        {
          target,
          named,
          existing,
          lines,
          suffixItemNumber: input.suffixItemNumber,
          changeDescription: input.changeDescription,
        },
        { topLevelId: rootItemId, userId, options },
      ),
      userId,
    )
  }

  /**
   * Pull items of other designs into this one: each becomes a usage, the BOM
   * lines between them become lines between the usages, and what they replace
   * goes — the cross-design reference that stood for the chain, or the line of
   * a part of this design that pointed at its top.
   *
   * The write behind POST /designs/:id/cross-references. An item this design
   * already has a usage of is that usage, as it stands.
   */
  static async pullInChain(
    input: {
      designId: string
      /** The chain: its topmost item first. */
      itemIds: Array<string>
      branchId?: string | null
      /** The reference the usages replace. One already gone is no matter. */
      referenceId?: string | null
      /** The line to point at the topmost usage; see `requireWritableLine`. */
      parentLineId?: string | null
      suffixItemNumber?: boolean
    },
    userId: string,
    options: CopyOptions = {},
  ): Promise<CopyResult> {
    const { designId, branchId, referenceId, parentLineId } = input
    const itemIds = [...new Set(input.itemIds)]
    const topmostId = itemIds.at(0)
    if (!topmostId) throw new ValidationError('No items to pull in')

    const target = await resolveStructureTarget(designId, branchId)
    const named = await this.requireItems(itemIds)
    const existing = await this.usagesOnTarget(target, named)

    // A usage that was here already keeps its own lines, so an item that would
    // hang under nothing else has nowhere to go: it is that usage's structure
    // to edit, not this chain's to bring in.
    const chainLines = await this.bomLinesOf(itemIds)
    for (const original of named) {
      if (original.id === topmostId || existing.has(original.id)) continue
      const above = chainLines.filter((line) => line.targetId === original.id)
      if (
        above.length > 0 &&
        above.every((line) => existing.has(line.sourceId))
      ) {
        throw new ConflictError(
          `${original.itemNumber} sits under an item this design already has a copy of. Pull it in from under that copy.`,
        )
      }
    }

    const parentLine = parentLineId
      ? await requireWritableLine(target, parentLineId, userId)
      : null

    return this.writeCopies(
      {
        ...(await this.planCopies(
          {
            target,
            named,
            existing,
            lines: chainLines.filter((line) => !existing.has(line.sourceId)),
            suffixItemNumber: input.suffixItemNumber,
          },
          // The topmost usage replaces a cross-design root, so it is a
          // top-level part of this design — unless a line is pointed at it,
          // in which case it arrives as that part's child.
          { topLevelId: parentLine ? null : topmostId, userId, options },
        )),
        reference: referenceId
          ? { id: referenceId, branchId: target.onMain ? null : branchId! }
          : null,
        repoint: parentLine ? { ...parentLine, toItemId: topmostId } : null,
      },
      userId,
    )
  }

  /**
   * Everything a copy into a design has to pass and to look up, before the
   * transaction that writes it.
   */
  private static async planCopies(
    copy: Pick<
      CopyPlan,
      | 'target'
      | 'named'
      | 'existing'
      | 'lines'
      | 'suffixItemNumber'
      | 'changeDescription'
    >,
    {
      topLevelId,
      userId,
      options,
    }: { topLevelId: string | null; userId: string; options: CopyOptions },
  ): Promise<CopyPlan> {
    const { target, named, existing, suffixItemNumber } = copy
    const originals = named.filter((item) => !existing.has(item.id))

    // Charged before any of them is written, and before the checks below quote
    // one of their item numbers back.
    if (originals.length > 0) {
      await options.authorize?.(originals)
      await assertNoForeignDraft(originals, ownersOn(target.branch))
      await assertTakesNewItems(
        target,
        originals.map((item) => item.itemType),
      )
    }

    const sources = await this.sourcesOf(originals, userId)

    let suffix = ''
    if (suffixItemNumber) {
      const [design] = await db
        .select({ code: designs.code })
        .from(designs)
        .where(eq(designs.id, target.designId))
      suffix = design?.code ? `-${design.code}` : ''
      const tooLong = originals.filter(
        (item) => item.itemNumber.length + suffix.length > 100,
      )
      if (tooLong.length > 0) {
        throw new ValidationError(
          `${tooLong.length} item number(s) would exceed 100 characters when suffixed (e.g., "${tooLong[0]!.itemNumber}${suffix}")`,
        )
      }
    }

    const initialStates = new Map<string, string>()
    for (const { itemType } of originals) {
      if (!initialStates.has(itemType)) {
        initialStates.set(
          itemType,
          await LifecycleService.getInitialStateId(itemType),
        )
      }
    }

    const plan = {
      ...copy,
      originals,
      sources,
      suffix,
      initialStates,
      topLevelId,
    }
    await this.assertNumbersNeverGivenOut(plan)
    return plan
  }

  /**
   * Refuse a copy whose item number a release gave out before in the target
   * design, to another item of the type: the current one, one that was deleted
   * since, or one the same change order deletes. A release gives a number out
   * once, so the copy could be written and never be released.
   */
  private static async assertNumbersNeverGivenOut(
    plan: CopyPlan,
  ): Promise<void> {
    const { target, originals } = plan
    if (originals.length === 0) return
    const numberFor = (itemType: string, itemNumber: string) =>
      `${itemType}\u0000${itemNumber}`
    const planned = originals.map((original) => ({
      itemType: original.itemType,
      itemNumber: this.numberOfCopy(plan, original),
    }))
    const wanted = new Set(
      planned.map((copy) => numberFor(copy.itemType, copy.itemNumber)),
    )
    const taken = (
      await db
        .select({
          itemNumber: items.itemNumber,
          itemType: items.itemType,
          masterId: items.masterId,
        })
        .from(items)
        .where(
          and(
            eq(items.designId, target.designId),
            inArray(
              items.itemNumber,
              planned.map((copy) => copy.itemNumber),
            ),
            notWorkingRevision(),
          ),
        )
    ).find((item) => wanted.has(numberFor(item.itemType, item.itemNumber)))
    if (!taken) return

    const deletedHere = (
      await db
        .select({ id: branchItems.id })
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, target.branch.id),
            eq(branchItems.itemMasterId, taken.masterId),
            eq(branchItems.changeType, 'deleted'),
          ),
        )
    ).at(0)
    const instead = plan.suffix
      ? 'create a part with a number of its own'
      : "add the copy with this design's suffix on its number"
    throw new ConflictError(
      `The number ${taken.itemNumber} was given out before in this design, and a release gives a number out only once. ` +
        (deletedHere
          ? `Take the deletion of ${taken.itemNumber} off this ${target.branch.changeOrderItemId ? 'change order' : 'workspace'} to keep that item, or ${instead}.`
          : `${instead.charAt(0).toUpperCase()}${instead.slice(1)}.`),
    )
  }

  /**
   * Write a planned copy: one transaction over the usages, their tracking and
   * registration on the branch, the lines between them, and what they replace,
   * so a failure on the way leaves nothing behind. It starts by making sure
   * the plan still stands: other requests ran while it was made.
   */
  private static async writeCopies(
    plan: CopyPlan,
    userId: string,
  ): Promise<CopyResult> {
    try {
      return await this.writeCopiesInTransaction(plan, userId)
    } catch (error) {
      if (constraintBroken(error) !== ITEM_NUMBER_UNIQUE) throw error
      throw await this.itemNumberTaken(plan)
    }
  }

  /** An item number a planned copy cannot have, as the refusal names it. */
  private static async itemNumberTaken(
    plan: CopyPlan,
  ): Promise<AlreadyExistsError> {
    const planned = plan.originals.map((original) => ({
      itemType: original.itemType,
      itemNumber: this.numberOfCopy(plan, original),
    }))
    const [taken] = await db
      .select({ itemType: items.itemType, itemNumber: items.itemNumber })
      .from(items)
      .where(
        and(
          eq(items.designId, plan.target.designId),
          eq(
            items.revision,
            this.startingRevision(
              plan.target.onMain ? undefined : plan.target.branch.id,
            ),
          ),
          inArray(
            items.itemNumber,
            planned.map((copy) => copy.itemNumber),
          ),
        ),
      )
      .limit(1)
    // Taken by nothing that is there: two of the copies would share it
    const seen = new Set<string>()
    const twice = planned.find(
      ({ itemNumber }) => seen.has(itemNumber) || !seen.add(itemNumber),
    )
    const { itemType, itemNumber } = taken ?? twice ?? planned[0]!
    return new AlreadyExistsError(itemType, itemNumber, {
      designId: plan.target.designId,
    })
  }

  private static numberOfCopy(plan: CopyPlan, original: ItemRow): string {
    return plan.suffix
      ? `${original.itemNumber}${plan.suffix}`
      : plan.sources.get(original.id)!.fields.itemNumber
  }

  /**
   * Refuse a plan that no longer describes the target. A copy made meanwhile
   * is not made again beside it, and a usage the plan was going to use and
   * that is gone, or replaced by another version, is not used.
   */
  private static async assertUsagesUnchanged(
    { target, named, existing }: CopyPlan,
    tx: TransactionClient,
  ): Promise<void> {
    const now = await this.usagesOnTarget(target, named, tx)
    for (const { id } of named) {
      const planned = existing.get(id)
      const usage = now.get(id)
      if (usage?.id === planned?.id) continue
      if (planned) {
        throw new ConflictError(
          `This design's ${planned.itemNumber} was changed while this was being added. Reload and try again.`,
        )
      }
      throw new AlreadyExistsError(usage!.itemType, usage!.itemNumber, {
        designId: target.designId,
      })
    }
  }

  private static async writeCopiesInTransaction(
    plan: CopyPlan,
    userId: string,
  ): Promise<CopyResult> {
    const { target, originals, repoint, reference } = plan
    const branchId = target.onMain ? undefined : target.branch.id
    /** Original → usage: those the design already has, then the new ones. */
    const usageIds = new Map(
      [...plan.existing].map(([itemId, usage]) => [itemId, usage.id]),
    )

    const result = await db.transaction(async (tx) => {
      if (branchId) await holdWorkflow(tx, branchId)
      // The rows of this design the copy nests, and those its lines name,
      // before its branch. Those of them without a revision are held as well:
      // their first release has to find what is made of them here.
      const drafts = draftsNamed([...originals, ...plan.existing.values()])
      await holdContent(tx, [...drafts, repoint?.parent], {
        items: [...plan.existing.values(), ...plan.named]
          .filter((item) => item.designId === target.designId)
          .map((item) => item.id),
        named: plan.lines
          .map((line) => line.targetId)
          .filter((itemId) => !usageIds.has(itemId)),
      })
      await holdTarget(
        target,
        originals.map((item) => item.itemType),
        tx,
      )
      await this.assertUsagesUnchanged(plan, tx)

      if (reference) {
        await CrossDesignReferenceService.pullInReference(
          reference.id,
          reference.branchId,
          userId,
          tx,
        )
      }

      const created: Array<ItemRow> = []
      for (const original of originals) {
        const itemNumber = this.numberOfCopy(plan, original)
        if (branchId) {
          // The branch may have had this number before, and given it up
          await freeWorkingRevision(
            branchId,
            {
              designId: target.designId,
              itemNumber,
              itemType: original.itemType,
            },
            userId,
            tx,
          )
        }
        const { usage } = await this.createUsage(
          {
            definitionId: original.id,
            targetDesignId: target.designId,
            // What the caller added is a top-level part of the design's
            // structure; everything below it arrives as a child of it.
            inDesignStructure: original.id === plan.topLevelId,
            branchId,
            state: plan.initialStates.get(original.itemType),
            source: plan.sources.get(original.id),
            overrides: { itemNumber },
          },
          userId,
          tx,
        )
        usageIds.set(original.id, usage.id)
        created.push(usage)

        await tx.insert(branchItems).values({
          branchId: target.branch.id,
          itemMasterId: usage.masterId,
          currentItemId: usage.id,
          // No base on a branch: the usage is new there
          baseItemId: target.onMain ? usage.id : null,
          changeType: target.onMain ? null : 'added',
        })
        if (branchId) {
          await ChangeOrderService.registerBranchChange(
            branchId,
            usage.masterId,
            usage.id,
            userId,
            tx,
            plan.changeDescription,
          )
        }
      }

      // Both ends copied: remap. An end that was not (e.g. a library item, or
      // a child outside the chain) keeps the original reference.
      const added: Array<Line> = []
      for (const line of plan.lines) {
        const sourceId = usageIds.get(line.sourceId)
        if (!sourceId) continue
        const copied = await tx
          .insert(itemRelationships)
          .values({
            sourceId,
            targetId: usageIds.get(line.targetId) ?? line.targetId,
            relationshipType: line.relationshipType,
            quantity: line.quantity,
            findNumber: line.findNumber,
            referenceDesignator: line.referenceDesignator,
            metadata: line.metadata,
            option: line.option,
            targetMakeCode: line.targetMakeCode,
            isComposite: line.isComposite,
            isDirected: line.isDirected,
            multiplicityLower: line.multiplicityLower,
            multiplicityUpper: line.multiplicityUpper,
            usageAttributes: line.usageAttributes,
            createdBy: userId,
            modifiedBy: userId,
          })
          .returning()
        added.push(...copied)
      }

      // The parent's line now points at a different master, which to a
      // structure consumer is a line removed and a line added; its own
      // properties did not change, so `relationship.updated` would say the
      // wrong thing. Same relationship id on both.
      if (repoint) {
        const [repointed] = await tx
          .update(itemRelationships)
          .set({
            targetId: usageIds.get(repoint.toItemId)!,
            modifiedBy: userId,
          })
          .where(
            and(
              eq(itemRelationships.id, repoint.line.id),
              eq(itemRelationships.targetId, repoint.line.targetId),
            ),
          )
          .returning()
        if (!repointed) {
          throw new ConflictError(
            'The line was changed while this was being pulled in. Reload and try again.',
          )
        }
        await publishStructureEdges(tx, RELATIONSHIP_REMOVED, [
          { edge: repoint.line, actorId: userId },
        ])
        added.push(repointed)
      }

      // Every line written, recorded as the one-at-a-time mutators record
      // theirs: it is structure somebody added to this design.
      await publishStructureEdges(
        tx,
        RELATIONSHIP_ADDED,
        added.map((edge) => ({ edge, actorId: userId })),
      )

      // A usage that already stood in this design and now hangs under another
      // part is a child, no longer a top-level part — as far as this write may
      // reach it: main's row is not a branch's to change.
      await ItemRelationshipService.clearDesignationOfNestedTargets(added, tx)

      return { items: created, relationshipsCreated: added.length }
    })

    // Each usage begins a thread of its own, and its definition's gains one.
    ThreadCacheService.invalidateForItemsSoon([
      ...usageIds.keys(),
      ...usageIds.values(),
    ])
    return result
  }

  /** These items, each of them there, in the order they are named. */
  private static async requireItems(
    itemIds: Array<string>,
    resource = 'Item',
    client: TransactionClient | typeof db = db,
  ): Promise<Array<ItemRow>> {
    const wanted = [...new Set(itemIds)]
    if (wanted.length === 0) return []
    const rows = await client
      .select()
      .from(items)
      .where(and(inArray(items.id, wanted), notDeleted()))
    const byId = new Map(rows.map((row) => [row.id, row]))
    return wanted.map((itemId) => {
      const row = byId.get(itemId)
      if (!row) throw new NotFoundError(resource, itemId)
      return row
    })
  }

  private static async bomLinesOf(
    itemIds: Array<string>,
  ): Promise<Array<Line>> {
    if (itemIds.length === 0) return []
    return db
      .select()
      .from(itemRelationships)
      .where(
        and(
          inArray(itemRelationships.sourceId, itemIds),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )
  }

  // ============================================================================
  // Helper Methods
  // ============================================================================

  /**
   * Check if an item is a usage (has usageOf set)
   */
  static isUsage(item: { usageOf?: string | null }): boolean {
    return item.usageOf != null
  }

  /**
   * Check if an item is a definition (usageOf is null)
   */
  static isDefinition(item: { usageOf?: string | null }): boolean {
    return item.usageOf == null
  }

  /**
   * Get the appropriate SysML type for an item type.
   *
   * @param itemType - The Cascadia item type (Part, Document, etc.)
   * @param isUsage - Whether this is a usage (true) or definition (false)
   * @returns The SysML type string
   */
  static getSysmlType(itemType: string, isUsage: boolean): string | null {
    const mapping =
      this.SYSML_TYPE_MAP[itemType] ?? getTypeHandler(itemType)?.sysml
    if (!mapping) {
      return null
    }
    return isUsage ? mapping.usage : mapping.definition
  }

  /**
   * Get the inheritance configuration for an item type.
   *
   * @param itemType - The Cascadia item type
   * @returns The inheritance configuration
   */
  static getInheritanceConfig(itemType: string): ItemTypeInheritanceConfig {
    switch (itemType) {
      case 'Part':
        return this.PART_INHERITANCE
      case 'Document':
        return this.DOCUMENT_INHERITANCE
      case 'Task':
        return this.TASK_INHERITANCE
      default:
        // A module package's type declares its own; otherwise every field
        // is copied.
        return {
          itemType,
          fields: getTypeHandler(itemType)?.usageFields ?? [],
        }
    }
  }

  // ============================================================================
  // Private Methods
  // ============================================================================

  /**
   * Copy type-specific data from definition to usage, respecting inheritance config.
   *
   * The definition's whole extension row is the starting point, and the
   * config adjusts it: a `usage-only` field starts empty (or overridden),
   * everything else keeps the definition's value unless overridden. Starting
   * from the row rather than from the field list is deliberate — the list is
   * a policy over columns, not an inventory of them. When it doubled as the
   * inventory, a column it did not mention never reached the usage: a Part's
   * `trackingMode` was one, so every usage of a serial- or lot-tracked part
   * came out untracked, and each column added since would have had to be
   * remembered here as well.
   */
  private static async copyTypeSpecificData(
    client: TransactionClient | typeof db,
    definition: typeof items.$inferSelect,
    usageItemId: string,
    inheritConfig: ItemTypeInheritanceConfig,
    overrides?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const defTypeData = await this.getTypeSpecificData(
      definition.itemType,
      definition.id,
      client,
    )
    const table = getTypeHandler(definition.itemType)?.table
    if (!defTypeData || !table) {
      return null
    }

    const insertData = extensionRowCopy(defTypeData, usageItemId)

    for (const fieldConfig of inheritConfig.fields) {
      if (fieldConfig.mode === 'usage-only') {
        // Usage-only fields start as null unless overridden
        insertData[fieldConfig.fieldName] =
          overrides?.[fieldConfig.fieldName] ?? null
      } else {
        // Copy from definition (both 'inherit' and 'copy' modes)
        // For 'inherit', this is the initial value; queries will use definition value
        // For 'copy', this becomes the usage's own value that can diverge
        insertData[fieldConfig.fieldName] =
          overrides?.[fieldConfig.fieldName] ??
          defTypeData[fieldConfig.fieldName] ??
          null
      }
    }

    // The handler's table rather than its `insert`: that one normalises form
    // input through a column list of its own.
    await client.insert(table).values(insertData)

    return insertData
  }

  /**
   * Get type-specific data for an item: its extension row, whole.
   */
  private static async getTypeSpecificData(
    itemType: string,
    itemId: string,
    client?: TransactionClient | typeof db,
  ): Promise<Record<string, unknown> | null> {
    const table = getTypeHandler(itemType)?.table
    if (!table) {
      return null
    }

    const dbClient = client ?? db
    const row = await dbClient
      .select()
      .from(table)
      .where(eq(table.itemId, itemId))
      .limit(1)
      .then((rows: Array<Record<string, unknown>>) => rows.at(0))
    return row ?? null
  }
}
