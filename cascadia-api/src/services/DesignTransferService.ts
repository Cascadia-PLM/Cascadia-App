// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray, ne } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import {
  branchItems,
  branches,
  designCrossReferences,
  designs,
  itemRelationships,
  items,
  parts,
  tags,
  vaultFiles,
} from '../db/schema'
import { notDeleted } from '../db/filters'
import {
  BranchProtectionError,
  ConflictError,
  NotFoundError,
  ResourceLockedError,
  ValidationError,
} from '../errors'
import { canEditOnMain } from '../items/branch-protection'
import { holdContent } from '../items/hold-content'
import { runRelationshipEffects } from '../items/relationship-effects'
import { publishStructureEdges } from '../items/structure-events'
import { ItemService } from '../items/services/ItemService'
import {
  ITEM_UPDATED,
  RELATIONSHIP_REMOVED,
  publishDomainEvent,
} from '../events'
import { LifecycleService } from './LifecycleService'
import { BranchService } from './BranchService'
import { CommitService } from './CommitService'
import { VersionResolver } from './VersionResolver'
import { ThreadCacheService } from './ThreadCacheService'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import type { PartType } from '@cascadia/commons/items/types/part'

/**
 * How a design transfer resolves an item's outgoing BOM children.
 *
 * There is deliberately no default: the caller names one, so a move that would
 * silently detach a bought assembly's internal BOM cannot be requested by
 * accident. `move-subtree` is intentionally absent — moving a subtree is a
 * separate, larger decision the owner has not made yet.
 */
export type DesignTransferChildPolicy = 'refuse' | 'detach'

export interface DesignTransferResult {
  item: PersistedItem
  commit: { id: string }
  /** Outgoing BOM relationship ids deleted when `childPolicy` is 'detach'. */
  detachedRelationshipIds: Array<string>
}

/**
 * Move an item's design — the identity-preserving counterpart to
 * `ItemService.update`, which refuses a `designId` change because the design
 * owns the item's branches, commits and BOM structure.
 *
 * This operation moves the item *row* (same `items.id` / `masterId`; files
 * stay attached because `vault_files.item_id` still points at the same row),
 * re-anchors its version history with one transfer commit on the target's
 * `main` branch, and resolves the item's outgoing BOM children per
 * `childPolicy`. The item's pre-move commits remain owned by the source design
 * as immutable provenance — commits cannot be physically re-parented across
 * designs without breaking the source `main` chain.
 */
export class DesignTransferService {
  /**
   * Move `itemId` from its current design into `targetDesignId`.
   *
   * Eligibility (each refusal carries a stable code):
   * - a root definition (`usage_of` null),
   * - Draft (not released lineage),
   * - no live branch/ECO membership and no checkout held (the item itself, and
   *   — under `childPolicy: 'detach'` — any outgoing BOM child),
   * - incoming BOM parents must stay in scope: a Library target, or every
   *   parent already in the target design (`MOVE_DESIGN_PARENT_OUT_OF_SCOPE`),
   * - no usages; cross-design references naming it are kept and re-pointed, but
   *   a reference already held by the target design is refused
   *   (`MOVE_DESIGN_REFERENCE_SAME_DESIGN`),
   * - no tag on the source design whose commit baseline includes the item
   *   (`MOVE_DESIGN_TAG_INCLUDES_ITEM`) — moving out from under a baseline
   *   would silently change what that baseline means,
   * - source and target in the same program,
   * - target design exists, is not archived, has a `main` branch and admits
   *   the item (its branch-protection verdict),
   * - target has no `(itemNumber, revision, itemType)` collision.
   *
   * `partType` is an optional, explicit type change for a `Part` item: omitted
   * leaves the part's type unchanged (including into a Library target); a
   * supplied value equal to the current one records no change; a supplied
   * value on a non-Part item is refused (`MOVE_DESIGN_PART_TYPE_NOT_PART`).
   *
   * The whole write is one transaction: a failure at any step rolls the move,
   * the edge detach, the reference re-point and the event log back together.
   */
  static async moveDesign(
    itemId: string,
    targetDesignId: string,
    childPolicy: DesignTransferChildPolicy,
    userId: string,
    partType?: PartType,
  ): Promise<DesignTransferResult> {
    // Reads and validations run against the pool; the write below is a single
    // transaction. This matches ItemService.update's read-then-write shape,
    // and like it the write begins by making sure that the item is still the
    // one that was validated (`holdContent`).
    const item = await ItemService.findById(itemId)
    if (!item) {
      throw new NotFoundError('Item', itemId, { operation: 'moveDesign' })
    }

    // A `partType` request only means anything for a Part row; refuse it on
    // every other item type before any other check, with a stable code.
    if (partType !== undefined && item.itemType !== 'Part') {
      throw new ValidationError(
        `partType can only be set when moving a Part item`,
        [
          {
            field: 'partType',
            message: 'partType is only valid for Part items',
            code: 'MOVE_DESIGN_PART_TYPE_NOT_PART',
          },
        ],
        { operation: 'moveDesign', itemId },
      )
    }

    // A design-less item (ChangeOrder, Tool, PhysicalPart, …) has no design to
    // move out of. A usage (usage_of set) is a copy of a definition, not the
    // definition itself — the definition is what a move must act on.
    if (!item.designId) {
      throw new ValidationError(
        'Item has no design to move out of',
        undefined,
        {
          operation: 'moveDesign',
          itemId,
        },
      )
    }
    if (item.usageOf != null) {
      throw new ValidationError(
        'Only a definition (usage_of null) can be moved; move the definition, not a usage copy',
        [
          {
            field: 'itemId',
            message: 'item is a usage copy, not a definition',
            code: 'MOVE_DESIGN_NOT_DEFINITION',
          },
        ],
        { operation: 'moveDesign', itemId },
      )
    }

    // Released lineage is immutable outside an ECO, for a move as for any
    // other content edit. The verdict is the lifecycle's, never a literal.
    if (
      await LifecycleService.isReleasedFamilyState(item.itemType, item.state)
    ) {
      throw new BranchProtectionError(
        `Item '${item.itemNumber}' is released; move it through a change order, not directly`,
        { operation: 'moveDesign', itemId, refusal: 'item-released' },
      )
    }

    const sourceDesign = await db
      .select({
        id: designs.id,
        code: designs.code,
        programId: designs.programId,
      })
      .from(designs)
      .where(eq(designs.id, item.designId))
      .limit(1)
      .then((rows) => rows.at(0))
    if (!sourceDesign) {
      throw new NotFoundError('Design', item.designId, {
        operation: 'moveDesign',
      })
    }

    // A tag on the source design names an auditable baseline. Moving the item
    // out from under a baseline whose commit history includes it would change
    // what that baseline means, so refuse before any write. `getItemAtTag`
    // resolves the item only when the tag's commit ancestry actually includes
    // a version of it — a tag made before the item existed, or on another
    // design, resolves to null and must not block.
    const sourceTags = await db
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .where(eq(tags.designId, item.designId))
    for (const tag of sourceTags) {
      const atTag = await VersionResolver.getItemAtTag(item.masterId, tag.id)
      if (atTag) {
        throw new ValidationError(
          `Cannot move item '${item.itemNumber}': tag '${tag.name}' on the source design includes this item`,
          [
            {
              field: 'itemId',
              message: 'a tag on the source design includes this item',
              code: 'MOVE_DESIGN_TAG_INCLUDES_ITEM',
            },
          ],
          {
            operation: 'moveDesign',
            itemId,
            tagId: tag.id,
            tagName: tag.name,
          },
        )
      }
    }

    const targetDesign = await db
      .select({
        id: designs.id,
        code: designs.code,
        programId: designs.programId,
        designType: designs.designType,
        isArchived: designs.isArchived,
      })
      .from(designs)
      .where(eq(designs.id, targetDesignId))
      .limit(1)
      .then((rows) => rows.at(0))
    if (!targetDesign) {
      throw new NotFoundError('Design', targetDesignId, {
        operation: 'moveDesign',
      })
    }
    if (targetDesign.isArchived) {
      throw new ValidationError(
        `Target design '${targetDesign.code}' is archived`,
        [
          {
            field: 'targetDesignId',
            message: 'target design is archived',
            code: 'MOVE_DESIGN_TARGET_ARCHIVED',
          },
        ],
        { operation: 'moveDesign', targetDesignId },
      )
    }
    // A Family design is a container, not a place that owns items.
    if (targetDesign.designType === 'Family') {
      throw new ValidationError(
        `Target design '${targetDesign.code}' is a Family container and does not own items`,
        [
          {
            field: 'targetDesignId',
            message: 'target design is a Family container',
            code: 'MOVE_DESIGN_TARGET_FAMILY',
          },
        ],
        { operation: 'moveDesign', targetDesignId },
      )
    }

    // Program is the authorization boundary: a move must not publish a row into
    // a program the source design is not a member of. Both must name the same
    // program (a program-less design is treated as "no common program").
    if (
      !sourceDesign.programId ||
      !targetDesign.programId ||
      sourceDesign.programId !== targetDesign.programId
    ) {
      throw new ValidationError(
        'Source and target design must belong to the same program',
        [
          {
            field: 'targetDesignId',
            message: 'designs are in different programs',
            code: 'MOVE_DESIGN_CROSS_PROGRAM',
          },
        ],
        { operation: 'moveDesign', itemId, targetDesignId },
      )
    }

    // The source's own edit gate: protected main, released ancestor, etc. —
    // exactly the verdict every other content edit asks.
    const sourceEdit = await canEditOnMain({
      designId: item.designId,
      itemType: item.itemType,
      masterId: item.masterId,
      state: item.state,
    })
    if (!sourceEdit.allowed) {
      throw new BranchProtectionError(
        `Cannot move item directly: ${sourceEdit.reason}`,
        { operation: 'moveDesign', itemId, refusal: sourceEdit.refusal },
      )
    }

    // The target must admit the item (its main branch protection). Asked about
    // a row that would land in its current (Draft) state.
    const targetAdmits = await canEditOnMain({
      designId: targetDesignId,
      itemType: item.itemType,
      state: item.state,
    })
    if (!targetAdmits.allowed) {
      throw new BranchProtectionError(
        `Target design does not accept the item: ${targetAdmits.reason}`,
        {
          operation: 'moveDesign',
          itemId,
          targetDesignId,
          refusal: targetAdmits.refusal,
        },
      )
    }

    const targetMainBranch = await BranchService.getMainBranch(targetDesignId)
    if (!targetMainBranch) {
      throw new ValidationError(
        `Target design '${targetDesign.code}' has no main branch`,
        [
          {
            field: 'targetDesignId',
            message: 'target design has no main branch',
            code: 'MOVE_DESIGN_NO_MAIN',
          },
        ],
        { operation: 'moveDesign', targetDesignId },
      )
    }

    // A live branch/ECO membership means the item is mid-change on a branch;
    // moving it out from under that branch is a different flow. The main
    // branch's own tracking row is a checkout lock, handled below, not a
    // membership — main is where the item already lives.
    const liveBranchMembership = await db
      .select({ id: branchItems.id })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        and(
          eq(branchItems.itemMasterId, item.masterId),
          ne(branches.branchType, BRANCH_TYPES.main),
          eq(branches.isArchived, false),
        ),
      )
      .limit(1)
    if (liveBranchMembership.length > 0) {
      throw new ValidationError(
        `Item '${item.itemNumber}' is tracked on a live branch; merge or discard that branch first`,
        [
          {
            field: 'itemId',
            message: 'item is on a live branch',
            code: 'MOVE_DESIGN_ITEM_ON_BRANCH',
          },
        ],
        { operation: 'moveDesign', itemId },
      )
    }

    // A checkout held by anyone (branch_items.checkedOutBy, any branch) or a
    // checked-out file blocks the move the same way it blocks any content edit.
    const checkedOutBranch = await db
      .select({ id: branchItems.id, checkedOutBy: branchItems.checkedOutBy })
      .from(branchItems)
      .where(eq(branchItems.itemMasterId, item.masterId))
      .then((rows) => rows.some((r) => r.checkedOutBy != null))
    const checkedOutFiles = await db
      .select({ id: vaultFiles.id })
      .from(vaultFiles)
      .where(
        and(eq(vaultFiles.itemId, itemId), eq(vaultFiles.isCheckedOut, true)),
      )
      .limit(1)
      .then((rows) => rows.length > 0)
    if (checkedOutBranch || checkedOutFiles) {
      throw new ResourceLockedError(item.itemNumber, 'checked out', {
        operation: 'moveDesign',
        itemId,
      })
    }

    // Incoming BOM edges: the item is used as a child by one or more parents.
    // The move keeps those edges untouched (they point at the same item id), so
    // it is valid when the destination keeps every parent in scope: a Library
    // target (globally reachable), or every parent already in the target
    // design. Otherwise a parent's assembly would keep a line to a version that
    // has left its design's scope.
    const incomingBom = await db
      .select({
        id: itemRelationships.id,
        sourceId: itemRelationships.sourceId,
      })
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.targetId, itemId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )
    if (incomingBom.length > 0 && targetDesign.designType !== 'Library') {
      const parentIds = [...new Set(incomingBom.map((e) => e.sourceId))]
      const parentsInTarget = await db
        .select({ id: items.id })
        .from(items)
        .where(
          and(inArray(items.id, parentIds), eq(items.designId, targetDesignId)),
        )
      if (parentsInTarget.length < parentIds.length) {
        throw new ValidationError(
          `Item '${item.itemNumber}' is a BOM child of an item in another design; move it into that design or a Library design`,
          [
            {
              field: 'itemId',
              message: 'a BOM parent is outside the target design',
              code: 'MOVE_DESIGN_PARENT_OUT_OF_SCOPE',
            },
          ],
          { operation: 'moveDesign', itemId },
        )
      }
    }

    const usages = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.usageOf, itemId), notDeleted()))
      .limit(1)
    if (usages.length > 0) {
      throw new ValidationError(
        `Item '${item.itemNumber}' has usage copies; moving it would strand them`,
        [
          {
            field: 'itemId',
            message: 'item has usage copies',
            code: 'MOVE_DESIGN_HAS_USAGES',
          },
        ],
        { operation: 'moveDesign', itemId },
      )
    }

    // Live cross-design references naming this item are kept, not refused: the
    // move re-points their denormalized sourceDesignId to the new owning design
    // in the same transaction. The one refusal is a reference already held by
    // the target design — moving the item there would turn it into a
    // same-design reference (the item would be "referenced by" the design it
    // now lives in).
    const references = await db
      .select({
        id: designCrossReferences.id,
        referencingDesignId: designCrossReferences.referencingDesignId,
      })
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencedItemId, itemId))
    if (references.some((r) => r.referencingDesignId === targetDesignId)) {
      throw new ValidationError(
        `Item '${item.itemNumber}' is already referenced by the target design; a move would make it a same-design reference`,
        [
          {
            field: 'itemId',
            message: 'the target design already references this item',
            code: 'MOVE_DESIGN_REFERENCE_SAME_DESIGN',
          },
        ],
        { operation: 'moveDesign', itemId },
      )
    }

    // Outgoing BOM children: the policy the caller explicitly chose. The full
    // row is selected so the relationship-removed facts can carry the edge as
    // the schema type it is.
    const outgoingBom = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )
    if (outgoingBom.length > 0 && childPolicy === 'refuse') {
      throw new ValidationError(
        `Item '${item.itemNumber}' has ${outgoingBom.length} outgoing BOM line(s); choose childPolicy 'detach' to drop them`,
        [
          {
            field: 'childPolicy',
            message: 'item has outgoing BOM children',
            code: 'MOVE_DESIGN_HAS_CHILDREN',
          },
        ],
        { operation: 'moveDesign', itemId },
      )
    }

    // A detach deletes BOM edges from under their child, so a child that is
    // checked out — by anyone — blocks the move, exactly as a checked-out item
    // does. Nothing has been written yet, so the parent, item and edges are all
    // left untouched.
    if (childPolicy === 'detach' && outgoingBom.length > 0) {
      const childIds = [...new Set(outgoingBom.map((e) => e.targetId))]
      const childRows = await db
        .select({ id: items.id, masterId: items.masterId })
        .from(items)
        .where(inArray(items.id, childIds))
      const childMasterIds = [...new Set(childRows.map((c) => c.masterId))]
      const childCheckedOutBranch = await db
        .select({ id: branchItems.id, checkedOutBy: branchItems.checkedOutBy })
        .from(branchItems)
        .where(inArray(branchItems.itemMasterId, childMasterIds))
        .then((rows) => rows.some((r) => r.checkedOutBy != null))
      const childCheckedOutFiles = await db
        .select({ id: vaultFiles.id })
        .from(vaultFiles)
        .where(
          and(
            inArray(vaultFiles.itemId, childIds),
            eq(vaultFiles.isCheckedOut, true),
          ),
        )
        .limit(1)
        .then((rows) => rows.length > 0)
      if (childCheckedOutBranch || childCheckedOutFiles) {
        throw new ResourceLockedError(
          item.itemNumber,
          'a BOM child is checked out',
          {
            operation: 'moveDesign',
            itemId,
          },
        )
      }
    }

    // Number + revision + type must be free in the target design (the unique
    // key `(itemNumber, revision, designId, itemType)`).
    const collision = await db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.designId, targetDesignId),
          eq(items.itemNumber, item.itemNumber),
          eq(items.revision, item.revision),
          eq(items.itemType, item.itemType),
          notDeleted(),
        ),
      )
      .limit(1)
    if (collision.length > 0) {
      throw new ConflictError(
        `Item number '${item.itemNumber}' (revision '${item.revision}') already exists in target design '${targetDesign.code}'`,
        {
          operation: 'moveDesign',
          itemId,
          targetDesignId,
          code: 'MOVE_DESIGN_NUMBER_EXISTS',
        },
      )
    }

    // An explicit `partType` rides the move in the same transaction. Omitted
    // leaves the part's type unchanged (including into a Library target); a
    // supplied value equal to the current one records no change.
    let partTypeChange: { oldValue: string | null; newValue: string } | null =
      null
    if (partType !== undefined) {
      const currentPartType = await db
        .select({ partType: parts.partType })
        .from(parts)
        .where(eq(parts.itemId, itemId))
        .limit(1)
        .then((rows) => rows.at(0)?.partType ?? null)
      if (currentPartType !== partType) {
        partTypeChange = {
          oldValue: currentPartType,
          newValue: partType,
        }
      }
    }

    return db
      .transaction(async (tx) => {
        await holdContent(tx, [{ item, branch: null }])

        // Detach outgoing BOM edges (childPolicy 'detach'). Delete, run the
        // relationship effects, and record the removals — all in this
        // transaction, so a rollback restores the edges with everything else.
        const detachedRelationshipIds: Array<string> = []
        const detachedFieldChanges: Array<{
          fieldName: string
          fieldPath: string
          oldValue: unknown
          newValue: unknown
          fieldCategory: 'relationship'
        }> = []
        const detachedMasterIds = new Set<string>()

        for (const edge of outgoingBom) {
          const target = await tx
            .select({
              id: items.id,
              masterId: items.masterId,
              itemNumber: items.itemNumber,
            })
            .from(items)
            .where(eq(items.id, edge.targetId))
            .limit(1)
            .then((rows) => rows.at(0))

          await tx
            .delete(itemRelationships)
            .where(eq(itemRelationships.id, edge.id))
          detachedRelationshipIds.push(edge.id)

          if (target) {
            detachedMasterIds.add(target.masterId)
            detachedFieldChanges.push({
              fieldName: 'bom_removed',
              fieldPath: 'relationships.BOM',
              oldValue: {
                targetId: edge.targetId,
                targetItemNumber: target.itemNumber,
                quantity: edge.quantity,
                findNumber: edge.findNumber,
                referenceDesignator: edge.referenceDesignator,
                targetMakeCode: edge.targetMakeCode,
              },
              newValue: null,
              fieldCategory: 'relationship',
            })
          }
        }

        if (detachedMasterIds.size > 0) {
          await runRelationshipEffects(tx, 'BOM', {
            cause: 'unlink',
            actorId: userId,
            sourceId: itemId,
            targetMasterIds: [...detachedMasterIds],
          })
        }
        if (outgoingBom.length > 0) {
          await publishStructureEdges(
            tx,
            RELATIONSHIP_REMOVED,
            outgoingBom.map((edge) => ({ edge, actorId: userId })),
          )
        }

        // One transfer commit on the target's main branch re-anchors history. It
        // carries the designId change, the explicit partType change (when
        // supplied), and any detached BOM lines; the pre-move commits stay in
        // the source design.
        const commit = await CommitService.create(
          {
            branchId: targetMainBranch.id,
            message: `Moved ${item.itemNumber} from ${sourceDesign.code} to ${targetDesign.code}`,
            itemChanges: [
              {
                itemId,
                changeType: 'modified',
                fieldChanges: [
                  {
                    fieldName: 'designId',
                    fieldCategory: 'core',
                    oldValue: sourceDesign.id,
                    newValue: targetDesignId,
                  },
                  ...(partTypeChange
                    ? [
                        {
                          fieldName: 'partType',
                          fieldCategory: 'type' as const,
                          oldValue: partTypeChange.oldValue,
                          newValue: partTypeChange.newValue,
                        },
                      ]
                    : []),
                  ...detachedFieldChanges,
                ],
              },
            ],
          },
          userId,
          tx,
        )

        // Repoint the row; identity (id/masterId/inDesignStructure/files) is
        // unchanged, commit_id now names the transfer commit in the new design.
        await tx
          .update(items)
          .set({
            designId: targetDesignId,
            commitId: commit.id,
            modifiedBy: userId,
            modifiedAt: new Date(),
          })
          .where(eq(items.id, itemId))

        // Re-point the denormalized owning design on any cross-design reference
        // to this item, so a reference that said "owned by COMMON-PARTS" says
        // "owned by PURCHASED" after the move.
        if (references.length > 0) {
          await tx
            .update(designCrossReferences)
            .set({
              sourceDesignId: targetDesignId,
              modifiedBy: userId,
              modifiedAt: new Date(),
            })
            .where(eq(designCrossReferences.referencedItemId, itemId))
        }

        // The explicit partType change, applied with the move in one write.
        if (partTypeChange) {
          await tx
            .update(parts)
            .set({ partType: partTypeChange.newValue })
            .where(eq(parts.itemId, itemId))
        }

        await publishDomainEvent(tx, ITEM_UPDATED, {
          actorId: userId,
          subject: { id: itemId, masterId: item.masterId },
          context: { designId: targetDesignId, branchId: targetMainBranch.id },
          payload: {
            itemId,
            masterId: item.masterId,
            itemType: item.itemType,
            itemNumber: item.itemNumber,
            name: item.name ?? null,
            designId: targetDesignId,
            revision: item.revision,
            state: item.state,
            branchId: targetMainBranch.id,
            changedFields: [
              'designId',
              ...(partTypeChange ? ['partType'] : []),
              ...detachedFieldChanges.map((f) => f.fieldName),
            ],
            commitId: commit.id,
          },
        })

        return { item, commit, detachedRelationshipIds }
      })
      .then(async (result) => {
        ThreadCacheService.invalidateForItemsSoon([
          itemId,
          ...outgoingBom.map((e) => e.targetId),
        ])
        // Return the post-move row (with any partType change applied) rather
        // than the pre-move snapshot captured above.
        const refreshed = await ItemService.findById(itemId)
        return refreshed ? { ...result, item: refreshed } : result
      })
  }
}
