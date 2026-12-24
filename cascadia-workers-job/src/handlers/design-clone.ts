// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { db } from '@cascadia/api/db'
import { withSerializableRetry } from '@cascadia/api/db/retry'
import { takeFirst } from '@cascadia/api/db/take-first'
import { items } from '@cascadia/api/db/schema/items'
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { branchItems } from '@cascadia/api/db/schema/versioning'
import { designCrossReferences } from '@cascadia/api/db/schema/crossReferences'
import { typeHandlerEntries } from '@cascadia/api/items/type-handlers'
import { copyTypeSpecificData } from '@cascadia/api/items/type-handlers/copy'
import { DesignService } from '@cascadia/api/services/DesignService'
import { LifecycleService } from '@cascadia/api/services/LifecycleService'
import { BranchService } from '@cascadia/api/services/BranchService'
import { CommitService } from '@cascadia/api/services/CommitService'
import { UsageService } from '@cascadia/api/services/UsageService'
import { VersionResolver } from '@cascadia/api/services/VersionResolver'
import { copyFiles, planFiles } from './design-clone-files'
import { planLines, versionsInUse, writeLines } from './design-clone-lines'
import type {
  CloneDesignPayload,
  CloneDesignResult,
} from '@cascadia/api/jobs/definitions/design/types'
import type { TransactionClient } from '@cascadia/api/db'
import type { JobContext, JobHandler } from '@cascadia/api/jobs/types'

type ItemRow = typeof items.$inferSelect

const BATCH_SIZE = 50

/**
 * Clone Design Handler (Usage-Based Model)
 *
 * Creates a new design by creating "usage" items that reference original "definition" items.
 * This follows the SysML v2 definition/usage pattern where:
 * - Definitions are canonical items (typically in Library)
 * - Usages reference definitions and can have local overrides
 *
 * When cloning Design B to create Design C:
 * - For each item in B, create a new usage in C
 * - The usage's `usageOf` points to the DEFINITION (not B's usage)
 * - Field values are copied inline from B (including B's modifications)
 * - All items start at Rev - and Draft state
 * - BOM relationships are copied with remapped IDs
 *
 * What is cloned is B as main shows it when the job starts. A revision main has
 * moved past and the copy on a change order are other rows of the same item,
 * with lines and files of their own. Those are not B's.
 */
export const cloneDesignHandler: JobHandler<
  CloneDesignPayload,
  CloneDesignResult
> = {
  type: 'design.clone',

  async execute(
    payload: CloneDesignPayload,
    context: JobContext,
  ): Promise<CloneDesignResult> {
    const {
      sourceDesignId,
      targetCode,
      targetName,
      targetDescription,
      targetProgramId,
      userId,
      suffixItemNumbers,
    } = payload

    // A failure after the target design is created must not leave it behind:
    // its code is unique, so the orphan blocks the retry the job config asks
    // for and the user's own retry through the route. See quarantineClone.
    let createdDesignId: string | null = null
    let createdItemIds: Array<string> = []
    const stopIfCancelled = () => {
      if (context.signal.aborted) throw new Error('Job cancelled')
    }

    try {
      // =========================================================================
      // 1. Validate source design
      // =========================================================================
      await context.updateProgress(5, 'Validating source design...')
      await context.log.info('Starting design clone (usage-based)', {
        sourceDesignId,
        targetCode,
      })

      const sourceDesign = await DesignService.getById(sourceDesignId)
      if (!sourceDesign) {
        throw new Error(`Source design not found: ${sourceDesignId}`)
      }

      const mainBranch = await BranchService.getMainBranch(sourceDesignId)
      if (!mainBranch) {
        throw new Error(`No main branch found for design: ${sourceDesignId}`)
      }

      // =========================================================================
      // 2. Get what the source's main shows: items, their lines and files
      // =========================================================================
      await context.updateProgress(10, 'Loading source items...')

      const onMain = await getItemsOnMain(mainBranch.id)
      // An item that was moved to another design leaves its row on main behind
      const sourceItems = onMain.filter(
        (item) => item.designId === sourceDesignId,
      )
      const lines = await planLines(sourceDesignId, onMain)
      const files = await planFiles(sourceItems)
      const totalItems = sourceItems.length

      await context.log.info(
        `Found ${totalItems} items and ${lines.lines.length} relationships to clone`,
      )

      // Validate that resulting item numbers won't exceed column length
      const sourceCodeSuffix = `-${sourceDesign.code}`
      const targetSuffix = `-${targetCode}`
      const tooLong = sourceItems.filter((item) => {
        if (item.itemNumber.endsWith(sourceCodeSuffix)) {
          // Replacement: remove old suffix, add new one
          const resultLength =
            item.itemNumber.length -
            sourceCodeSuffix.length +
            targetSuffix.length
          return resultLength > 100
        }
        if (suffixItemNumbers) {
          return item.itemNumber.length + targetSuffix.length > 100
        }
        return false
      })
      const firstTooLong = tooLong[0]
      if (firstTooLong) {
        throw new Error(
          `${tooLong.length} item number(s) would exceed 100 characters after suffix substitution (e.g., "${firstTooLong.itemNumber}")`,
        )
      }

      stopIfCancelled()

      // =========================================================================
      // 3. Create target design
      // =========================================================================
      await context.updateProgress(15, 'Creating target design...')

      const targetDesign = await DesignService.create(
        {
          programId: targetProgramId ?? sourceDesign.programId,
          name: targetName,
          code: targetCode,
          description: targetDescription ?? `Cloned from ${sourceDesign.code}`,
          designType: 'Engineering',
          cloneSourceDesignId: sourceDesignId,
        },
        userId,
      )
      createdDesignId = targetDesign.id

      const targetMainBranch = await BranchService.getMainBranch(
        targetDesign.id,
      )
      if (!targetMainBranch) {
        throw new Error('Failed to create main branch for target design')
      }

      await context.log.info('Created target design', {
        designId: targetDesign.id,
        code: targetDesign.code,
      })

      // =========================================================================
      // 3b. Copy cross-design references (baseline only)
      // =========================================================================
      // First of all, so that whoever releases or deletes a referenced draft
      // while the job runs finds the clone's reference to it.
      let crossReferencesCopied = 0

      const sourceCrossRefs = await db
        .select()
        .from(designCrossReferences)
        .where(
          and(
            eq(designCrossReferences.referencingDesignId, sourceDesignId),
            isNull(designCrossReferences.branchId),
          ),
        )

      if (sourceCrossRefs.length > 0) {
        for (const ref of sourceCrossRefs) {
          await db.insert(designCrossReferences).values({
            referencingDesignId: targetDesign.id,
            referencedItemId: ref.referencedItemId,
            sourceDesignId: ref.sourceDesignId,
            inDesignStructure: ref.inDesignStructure,
            notes: ref.notes,
            createdBy: userId,
            modifiedBy: userId,
          })
          crossReferencesCopied++
        }

        await context.log.info(
          `Copied ${crossReferencesCopied} cross-design references`,
        )
      }

      // =========================================================================
      // 4. Create the usages, with what they name
      // =========================================================================
      // All of it or none: until step 4b a copy names the source's parts and
      // files, as the row it was copied from does. And from one snapshot, so
      // that nobody who deletes an item of the source leaves the copy without
      // what its own tables say. Where others have meanwhile changed what the
      // snapshot is to build on, the number of a part a copy names for one, the
      // database has it start over.
      //
      // Progress is reported before and after, because a report takes a
      // database connection of its own. A cancelled job learns of it from the
      // next report, so it copies the items first and then removes them.
      await context.updateProgress(20, `Creating ${totalItems} usages...`)

      const initialStates = new Map<string, string>()
      for (const itemType of new Set(sourceItems.map((i) => i.itemType))) {
        initialStates.set(
          itemType,
          await LifecycleService.getInitialStateId(itemType),
        )
      }
      const { usageIdMap, filesReferenced } = await withSerializableRetry(
        () =>
          db.transaction(
            (tx) =>
              createUsages(tx, {
                sourceDesign,
                sourceItems,
                files,
                initialStates,
                targetDesignId: targetDesign.id,
                targetCode,
                targetMainBranchId: targetMainBranch.id,
                suffixItemNumbers,
                userId,
                stopIfCancelled,
              }),
            { isolationLevel: 'repeatable read' },
          ),
        5,
        ['40001', '40P01'],
      )
      createdItemIds = [...usageIdMap.values()]

      // 4c. The commit to record all cloned items (all are 'added'), apart from
      // the snapshot: whatever anybody adds to the new design moves its main
      // branch, and would have the copying start over each time
      if (createdItemIds.length > 0) {
        await CommitService.create(
          {
            branchId: targetMainBranch.id,
            message: `Cloned ${totalItems} items from ${sourceDesign.code}`,
            itemChanges: createdItemIds.map((itemId) => ({
              itemId,
              changeType: 'added',
            })),
          },
          userId,
        )
      }

      await context.log.info(`Created ${totalItems} usage items`)

      // =========================================================================
      // 5. Copy relationships (remapping IDs to new usages)
      // =========================================================================
      await context.updateProgress(80, 'Copying relationships...')
      stopIfCancelled()

      const relationshipsLeftOut = lines.leftOut
      const relationshipsCopied = await writeLines(lines, {
        cloneOf: new Map(
          sourceItems.map((item) => [item.id, usageIdMap.get(item.masterId)!]),
        ),
        userId,
      })

      await context.log.info(`Copied ${relationshipsCopied} relationships`)
      if (relationshipsLeftOut.length > 0) {
        await context.log.warn(
          `Left out ${relationshipsLeftOut.length} relationships`,
          { relationships: relationshipsLeftOut },
        )
      }

      // =========================================================================
      // 6. Done
      // =========================================================================
      await context.updateProgress(100, 'Complete')

      return {
        designId: targetDesign.id,
        designCode: targetDesign.code,
        itemsCloned: totalItems,
        relationshipsCloned: relationshipsCopied,
        relationshipsLeftOut,
        derivedFromCreated: 0, // No longer using DerivedFrom, usageOf provides traceability
        filesReferenced,
        crossReferencesCopied,
      }
    } catch (error) {
      if (createdDesignId) {
        await quarantineClone(
          { designId: createdDesignId, itemIds: createdItemIds, targetCode },
          context,
          userId,
        )
      }
      throw error
    }
  },
}

// =============================================================================
// Helper Functions
// =============================================================================

/** What the usages are made from, and the design they are made in. */
interface UsagesToCreate {
  sourceDesign: { id: string; code: string }
  sourceItems: ReadonlyArray<ItemRow>
  files: Awaited<ReturnType<typeof planFiles>>
  /** The state an item of each type starts in. */
  initialStates: ReadonlyMap<string, string>
  targetDesignId: string
  targetCode: string
  targetMainBranchId: string
  suffixItemNumbers: boolean | undefined
  userId: string
  stopIfCancelled: () => void
}

/**
 * Create the clone's items, with what they name.
 * Answers which item of the clone each source item, by master, became.
 */
async function createUsages(
  tx: TransactionClient,
  {
    sourceDesign,
    sourceItems,
    files,
    initialStates,
    targetDesignId,
    targetCode,
    targetMainBranchId,
    suffixItemNumbers,
    userId,
    stopIfCancelled,
  }: UsagesToCreate,
): Promise<{ usageIdMap: Map<string, string>; filesReferenced: number }> {
  const usageIdMap = new Map<string, string>() // sourceMasterId -> targetUsageId
  const masterIdMap = new Map<string, string>() // sourceMasterId -> targetMasterId
  let filesReferenced = 0

  await requireAll(tx, sourceItems)
  for (const sourceItem of sourceItems) {
    stopIfCancelled()

    // Use UsageService to resolve the canonical definition
    // - If source is already a usage, this follows the chain to the definition
    // - If source is a definition, it returns the source itself
    const definitionId = sourceItem.usageOf ?? sourceItem.id

    // Auto-assign sysmlType based on whether this is a usage
    // Since we're always creating usages here, always pass true
    const sysmlType = UsageService.getSysmlType(sourceItem.itemType, true)

    // Create new usage item
    const newMasterId = crypto.randomUUID()
    const newUsage = takeFirst(
      await tx
        .insert(items)
        .values({
          // New identity
          masterId: newMasterId,
          designId: targetDesignId,

          // Usage reference - this is the key for traceability!
          usageOf: definitionId,

          // Copy field values from source (including any modifications)
          itemNumber: applyItemNumberSuffix(
            sourceItem.itemNumber,
            sourceDesign.code,
            targetCode,
            suffixItemNumbers,
          ),
          revision: '-', // Fresh start
          itemType: sourceItem.itemType,
          name: sourceItem.name,
          // Fresh start at the lifecycle's initial state ID (WI-5.1)
          state: initialStates.get(sourceItem.itemType)!,
          isCurrent: true,
          attributes: sourceItem.attributes,
          sysmlType: sysmlType, // Auto-assigned based on item type
          metamodel: sourceItem.metamodel ?? 'cascadia',
          inDesignStructure: sourceItem.inDesignStructure,

          // Audit
          createdBy: userId,
          modifiedBy: userId,
        })
        .returning(),
      'cloned usage item',
    )

    usageIdMap.set(sourceItem.masterId, newUsage.id)
    masterIdMap.set(sourceItem.masterId, newMasterId)

    // Copy the type-specific row whole (these are the "overrides" on the
    // usage): every column carries over, including the source's own
    // modifications. Whole-row on purpose — a hand-written column list
    // here had dropped a Part's `trackingMode`, so every serial- or
    // lot-tracked part came out of a clone reset to `none`.
    await copyTypeSpecificData(
      sourceItem.itemType,
      sourceItem.id,
      newUsage.id,
      tx,
    )

    // Copy file references (not actual files - they reference same vault files)
    filesReferenced += await copyFiles(tx, files, sourceItem.id, newUsage.id)

    // Track on new design's main branch
    await tx.insert(branchItems).values({
      branchId: targetMainBranchId,
      itemMasterId: newUsage.masterId,
      currentItemId: newUsage.id,
      baseItemId: newUsage.id,
      changeType: null,
    })
  }

  // 4b. Re-point what the clone's rows name
  //
  // The whole-row copy above carries verbatim any column of a type's own
  // table that names another item or a file — a parent, a plan, the part
  // an instruction builds — so the clone's rows point back into the SOURCE
  // design. Each type that has such columns re-points them
  // (`TypeHandler.repointClone`). A pointer goes on naming the version it
  // was written against after its target is revised, so every version of a
  // cloned item leads to the clone. By master too: an item that was moved
  // into the source has earlier versions where it came from.
  const isOfSource = or(
    eq(items.designId, sourceDesign.id),
    inArray(items.masterId, [...usageIdMap.keys()]),
  )
  const versions = await tx
    .select({ id: items.id, masterId: items.masterId })
    .from(items)
    .where(isOfSource)
  // Read again, for what was uploaded since the files were planned
  const filesOfSource = await tx
    .select({ id: vaultFiles.id })
    .from(vaultFiles)
    .innerJoin(items, eq(items.id, vaultFiles.itemId))
    .where(isOfSource)
  // An item that has moved to another design may have left a row behind,
  // a cancelled change order's for one. It is that design's now, and
  // what names it stays as it is
  const moved = await versionsInUse(
    tx,
    await tx
      .select({ masterId: items.masterId, designId: items.designId })
      .from(items)
      .where(
        and(
          inArray(items.masterId, [
            ...new Set(
              versions
                .map(({ masterId }) => masterId)
                .filter((masterId) => !usageIdMap.has(masterId)),
            ),
          ]),
          ne(items.designId, sourceDesign.id),
        ),
      ),
  )
  const own = versions.filter(({ masterId }) => !moved.has(masterId))
  const maps = {
    itemIds: new Map(
      own.map(({ id, masterId }) => [id, usageIdMap.get(masterId) ?? null]),
    ),
    masterIds: new Map(
      own.map(({ masterId }) => [masterId, masterIdMap.get(masterId) ?? null]),
    ),
    fileIds: new Map(
      filesOfSource.map(({ id }) => [id, files.copyIds.get(id) ?? null]),
    ),
  }
  const usageIds = [...usageIdMap.values()]
  for (let i = 0; i < usageIds.length; i += BATCH_SIZE) {
    const batch = usageIds.slice(i, i + BATCH_SIZE)
    for (const [, handler] of typeHandlerEntries()) {
      await handler.repointClone?.(batch, maps, tx)
    }
  }

  return { usageIdMap, filesReferenced }
}

/**
 * Take a half-cloned design out of the way of the retry.
 *
 * The target design and its main branch are committed before anything is put
 * in it, so a failure anywhere after that leaves a design carrying the code the
 * user asked for. `designs.code` is unique, so both the configured retry and
 * the user's own retry through the route then fail on the duplicate rather than
 * on whatever actually went wrong — and the empty design is indistinguishable
 * from a real one in any listing.
 *
 * It is renamed and archived rather than deleted: that would have to walk
 * commits and branches too in the right order, inside a handler whose job is
 * already to report someone else's failure. Archiving keeps the design out of
 * the listings and the rename is what frees the code. What the clone put in it
 * goes, because nobody sees it there and it counts elsewhere: the search page
 * finds its items, what they are copies of cannot be moved, and what they refer
 * to cannot be deleted. What somebody else has added by then stays theirs, and
 * all of it stays where somebody works with it: the database refuses to delete
 * an item that a branch has opened or that another one hangs under.
 *
 * Never throws: it runs from a catch block, and the original error is the one
 * worth reporting.
 */
async function quarantineClone(
  {
    designId,
    itemIds,
    targetCode,
  }: { designId: string; itemIds: Array<string>; targetCode: string },
  context: JobContext,
  userId: string,
): Promise<void> {
  // `designs.code` is uppercase alphanumeric and hyphens, max 50.
  // By the design, not the job: a job that is tried again can fail again.
  const marker = `-FAILED-${designId.slice(0, 8).toUpperCase()}`
  const quarantinedCode = `${targetCode.slice(0, 50 - marker.length)}${marker}`

  try {
    await DesignService.update(designId, { code: quarantinedCode }, userId)
    await DesignService.archive(designId, userId)
    await context.log.warn(
      'Clone failed after the target design was created; the partial design has been archived and its code released',
      { designId, releasedCode: targetCode, archivedAs: quarantinedCode },
    )
    await db
      .delete(designCrossReferences)
      .where(eq(designCrossReferences.referencingDesignId, designId))
    await deleteItems(itemIds)
  } catch (cleanupError) {
    await context.log.error(
      'The partial design of a failed clone could not be cleaned up; if it still holds the requested code, it must be removed by hand, and otherwise its items stay in it',
      {
        designId,
        code: targetCode,
        error:
          cleanupError instanceof Error
            ? cleanupError.message
            : String(cleanupError),
      },
    )
  }
}

/** Delete the items of a clone that has failed: all of them, or none. */
async function deleteItems(itemIds: Array<string>): Promise<void> {
  if (itemIds.length === 0) return
  await db.transaction(async (tx) => {
    // Before the items: one of these can name the parent of its own item
    for (const [, { table }] of typeHandlerEntries()) {
      await tx.delete(table).where(inArray(table.itemId, itemIds))
    }
    await tx
      .delete(branchItems)
      .where(inArray(branchItems.currentItemId, itemIds))
    await tx.delete(items).where(inArray(items.id, itemIds))
  })
}

/**
 * Get all items main shows, using proper version resolution.
 *
 * This uses VersionResolver.getBranchItems, which returns the items from the
 * commit history. This is important because branchItems table only tracks
 * active modifications, not all items that exist on main.
 */
async function getItemsOnMain(mainBranchId: string) {
  const result = await VersionResolver.getBranchItems(mainBranchId)
  return result.items
}

/**
 * Stop if one of these was deleted since the clone began: a deleted draft
 * leaves no row of its type to copy. The job is tried again, without the item.
 */
async function requireAll(
  tx: TransactionClient,
  sourceItems: ReadonlyArray<Pick<ItemRow, 'id' | 'itemNumber'>>,
): Promise<void> {
  const found = await tx
    .select({ id: items.id })
    .from(items)
    .where(
      inArray(
        items.id,
        sourceItems.map((item) => item.id),
      ),
    )
  const there = new Set(found.map((item) => item.id))
  const gone = sourceItems.find((item) => !there.has(item.id))
  if (gone) {
    throw new Error(
      `${gone.itemNumber} was deleted while the design was being cloned`,
    )
  }
}

/**
 * Apply the target design code as a suffix to an item number.
 *
 * If the item number already ends with `-{sourceCode}` (from a previous clone),
 * that suffix is replaced with `-{targetCode}` to avoid double-suffixing.
 * Otherwise, `-{targetCode}` is appended only when `suffixItemNumbers` is true.
 */
function applyItemNumberSuffix(
  itemNumber: string,
  sourceCode: string,
  targetCode: string,
  suffixItemNumbers?: boolean,
): string {
  const sourceSuffix = `-${sourceCode}`
  if (itemNumber.endsWith(sourceSuffix)) {
    return `${itemNumber.slice(0, -sourceSuffix.length)}-${targetCode}`
  }
  if (!suffixItemNumbers) return itemNumber
  return `${itemNumber}-${targetCode}`
}
