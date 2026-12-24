// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm'
import { z } from 'zod'
import { TAG_TYPES } from '@cascadia/commons/versioning/branch-types'
import { resolveLifecycleType } from '@cascadia/commons/lifecycles/normalize'
import { moduleVisibleDesignsCondition } from '../modules/visibility'
import { db } from '../db'
import {
  DESIGN_CREATED,
  DESIGN_PROGRAM_CHANGED,
  publishDomainEvent,
} from '../events'
import { likeContains } from '../db/like-pattern'
import { notDeleted } from '../db/filters'
import {
  branches,
  commits,
  designWorkflowPolicies,
  designs,
  items,
  tags,
} from '../db/schema'
import { ConflictError, NotFoundError, ValidationError } from '../errors'
import { paginatedOrderBy } from '../db/paginated-order'
import { LifecycleDefinitionService } from '../lifecycles/LifecycleDefinitionService'
import type { SQL } from 'drizzle-orm'
import type { BranchProtectionScope } from '@cascadia/commons/types/program'
import type { DesignWorkflowPolicies } from '@cascadia/commons/types/design'
import type { ChangeOrderType } from '@cascadia/commons/items/types/change-order'
import type { TransactionClient } from '../db'
import { takeFirst } from '@/db/take-first'

/**
 * Design-scoped change-order workflow policy. Keys are the change-order types;
 * a `null` value means "use the ChangeOrder type's global mapping", and a
 * missing key means the same (the DB row is simply absent).
 */
const designWorkflowPoliciesSchema = z
  .object({
    ECO: z.string().uuid().nullable(),
    ECN: z.string().uuid().nullable(),
    MCO: z.string().uuid().nullable(),
    Deviation: z.string().uuid().nullable(),
    XCO: z.string().uuid().nullable(),
  })
  .partial()
  .optional()

const WORKFLOW_POLICY_CHANGE_TYPES = [
  'ECO',
  'ECN',
  'MCO',
  'Deviation',
  'XCO',
] as const satisfies ReadonlyArray<ChangeOrderType>

/** Canonical wire shape: every change type present, `null` when unset. */
function toDesignWorkflowPolicies(
  policies: DesignWorkflowPolicies | undefined,
): DesignWorkflowPolicies {
  const result: DesignWorkflowPolicies = {}
  for (const changeType of WORKFLOW_POLICY_CHANGE_TYPES) {
    result[changeType] = policies?.[changeType] ?? null
  }
  return result
}

/**
 * Every supplied workflow must be an existing, active Driving workflow: a
 * designed workflow policy points at a change-order workflow, and a Driven/Free
 * lifecycle cannot drive a change order.
 *
 * An entry that repeats `current` is not a new choice and is not checked: the
 * detail form submits the whole map with every edit, so a workflow deactivated
 * after it was chosen would otherwise block every other change to the design.
 */
async function validateDesignWorkflowPolicies(
  policies: DesignWorkflowPolicies | undefined,
  current?: DesignWorkflowPolicies,
): Promise<void> {
  if (!policies) return
  for (const changeType of WORKFLOW_POLICY_CHANGE_TYPES) {
    const workflowDefinitionId = policies[changeType]
    if (!workflowDefinitionId) continue
    if (workflowDefinitionId === current?.[changeType]) continue
    const definition =
      await LifecycleDefinitionService.getById(workflowDefinitionId)
    if (!definition) {
      throw new ValidationError(
        `Workflow definition '${workflowDefinitionId}' not found`,
        undefined,
        { field: `workflowPolicies.${changeType}` },
      )
    }
    if (!definition.isActive) {
      throw new ValidationError(
        `Workflow definition '${definition.name}' is not active`,
        undefined,
        { field: `workflowPolicies.${changeType}` },
      )
    }
    if (resolveLifecycleType(definition) !== 'Driving') {
      throw new ValidationError(
        `'${definition.name}' is not a change-order workflow (Driving lifecycle)`,
        undefined,
        { field: `workflowPolicies.${changeType}` },
      )
    }
  }
}

/** Replace every policy row of the design with the supplied map (inside `tx`). */
async function replaceDesignWorkflowPolicies(
  tx: TransactionClient,
  designId: string,
  policies: DesignWorkflowPolicies | undefined,
  userId: string,
): Promise<void> {
  await tx
    .delete(designWorkflowPolicies)
    .where(eq(designWorkflowPolicies.designId, designId))
  if (!policies) return
  const now = new Date()
  const rows = WORKFLOW_POLICY_CHANGE_TYPES.flatMap((changeType) => {
    const workflowDefinitionId = policies[changeType]
    return workflowDefinitionId ? [{ changeType, workflowDefinitionId }] : []
  })
  if (rows.length === 0) return
  await tx.insert(designWorkflowPolicies).values(
    rows.map((row) => ({
      designId,
      changeType: row.changeType,
      workflowDefinitionId: row.workflowDefinitionId,
      createdBy: userId,
      updatedAt: now,
      updatedBy: userId,
    })),
  )
}

// Zod schemas for validation
export const designCreateSchema = z.object({
  programId: z.string().uuid().optional().nullable(),
  name: z.string().min(1, 'Name is required').max(200),
  code: z
    .string()
    .min(1, 'Code is required')
    .max(50)
    .regex(/^[A-Z0-9-]+$/, 'Code must be uppercase alphanumeric with hyphens'),
  description: z.string().optional().nullable(),
  designType: z
    .enum(['Engineering', 'Library', 'Family'])
    .optional()
    .default('Engineering'),
  parentDesignId: z.string().uuid().optional().nullable(),
  cloneSourceDesignId: z.string().uuid().optional().nullable(),
  plannedQuantity: z.number().int().positive().optional().nullable(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  workflowPolicies: designWorkflowPoliciesSchema,
})

export const designUpdateSchema = designCreateSchema
  .partial()
  .omit({ designType: true })

export const tagCreateSchema = z.object({
  name: z.string().min(1, 'Tag name is required').max(100),
  description: z.string().optional(),
  tagType: z
    .enum([
      TAG_TYPES.baseline,
      TAG_TYPES.release,
      TAG_TYPES.milestone,
      TAG_TYPES.changeOrderRelease,
    ])
    .optional()
    .default('baseline'),
})

export type CreateDesignInput = z.infer<typeof designCreateSchema>
export type UpdateDesignInput = z.infer<typeof designUpdateSchema>
export type CreateTagInput = z.infer<typeof tagCreateSchema>

export interface DesignFilters {
  programId?: string
  designType?: 'Engineering' | 'Library' | 'Family'
  includeArchived?: boolean
  includeHierarchy?: boolean
  limit?: number
  offset?: number
}

/**
 * Search criteria for database-level filtering
 */
export interface DesignSearchCriteria {
  /** Pagination */
  limit?: number
  offset?: number
  /** Sorting */
  sortField?: string
  sortDirection?: 'asc' | 'desc'
  /** Global search across code, name, description */
  globalSearch?: string
  /** Column-specific filters */
  columnFilters?: Record<
    string,
    string | Array<string> | { min?: number; max?: number }
  >
  /** Filter by program IDs (for access control) */
  programIds?: Array<string> | null // null means "all programs" (admin)
  /** Include archived designs */
  includeArchived?: boolean
  /** Include global libraries (no program) */
  includeGlobalLibraries?: boolean
  /** Include unassigned designs (no program, type=Engineering) */
  includeUnassigned?: boolean
}

export interface DesignSearchResult {
  items: Array<typeof designs.$inferSelect>
  total: number
}

/**
 * Service for managing Designs, Branches, and Tags
 */
export class DesignService {
  /**
   * Validate that a parent design is valid for the given child design
   * Rules:
   * - Parent must exist
   * - Parent must be a 'family' type
   * - Parent must be in the same program (or both null)
   * - Child cannot be a 'family' type (no nested families)
   *
   * Given the transaction that writes the child, the parent's row is held as
   * it was judged: a family that moves at the same moment waits, and then
   * finds the child in it.
   */
  static async validateParentDesign(
    parentId: string,
    childProgramId: string | null | undefined,
    childDesignType: string,
    tx?: TransactionClient,
  ): Promise<void> {
    // Families cannot have parents (no nested families)
    if (childDesignType === 'Family') {
      throw new ValidationError(
        'Family designs cannot have a parent',
        undefined,
        {
          field: 'parentDesignId',
        },
      )
    }

    // Fetch parent design
    const parentRow = (tx ?? db)
      .select({
        designType: designs.designType,
        programId: designs.programId,
      })
      .from(designs)
      .where(eq(designs.id, parentId))
    const parent = (await (tx ? parentRow.for('share') : parentRow)).at(0)
    if (!parent) {
      throw new ValidationError('Parent design not found', undefined, {
        field: 'parentDesignId',
      })
    }

    // Parent must be a family type
    if (parent.designType !== 'Family') {
      throw new ValidationError(
        'Parent design must be a family type',
        undefined,
        {
          field: 'parentDesignId',
        },
      )
    }

    // Same program rule (both null or both same value)
    const parentProgramId = parent.programId ?? null
    const childProgram = childProgramId ?? null
    if (parentProgramId !== childProgram) {
      throw new ValidationError(
        'Parent and child designs must be in the same program',
        undefined,
        {
          field: 'parentDesignId',
        },
      )
    }
  }

  /**
   * Create a new design with main branch and initial commit
   */
  static async create(data: CreateDesignInput, userId: string) {
    const validated = designCreateSchema.parse(data)

    // Check for duplicate code (system-wide unique)
    const existing = await db
      .select({ id: designs.id })
      .from(designs)
      .where(eq(designs.code, validated.code))
      .limit(1)

    if (existing.length > 0) {
      throw new ValidationError('Design code already exists', undefined, {
        field: 'code',
      })
    }

    const designType = validated.designType
    const validateParent = async (tx?: TransactionClient) => {
      if (!validated.parentDesignId) return
      await this.validateParentDesign(
        validated.parentDesignId,
        validated.programId,
        designType,
        tx,
      )
    }
    await validateDesignWorkflowPolicies(validated.workflowPolicies)

    // Family designs don't have branches/commits - they're just containers
    if (designType === 'Family') {
      await validateParent()
      // Wrapped for the emit: this was a bare pool insert, and the fact has to
      // commit with the row. Both arms emit the same shape, so a consumer
      // cannot tell them apart except by the two fields that legitimately
      // differ.
      return db.transaction(async (tx) => {
        const design = takeFirst(
          await tx
            .insert(designs)
            .values({
              programId: validated.programId,
              name: validated.name,
              code: validated.code,
              description: validated.description,
              designType: 'Family',
              parentDesignId: validated.parentDesignId,
              cloneSourceDesignId: validated.cloneSourceDesignId,
              plannedQuantity: validated.plannedQuantity,
              attributes: validated.attributes || {},
              createdBy: userId,
            })
            .returning(),
        )

        await replaceDesignWorkflowPolicies(
          tx,
          design.id,
          validated.workflowPolicies,
          userId,
        )

        await publishDomainEvent(tx, DESIGN_CREATED, {
          actorId: userId,
          subject: { id: design.id },
          context: {
            programId: design.programId ?? undefined,
            designId: design.id,
          },
          payload: {
            designId: design.id,
            programId: design.programId,
            name: design.name,
            code: design.code,
            designType: design.designType,
            parentDesignId: design.parentDesignId,
            cloneSourceDesignId: design.cloneSourceDesignId,
            mainBranchId: null,
            initialCommitId: null,
          },
        })

        return {
          ...design,
          mainBranch: null,
          initialCommit: null,
          workflowPolicies: toDesignWorkflowPolicies(
            validated.workflowPolicies,
          ),
        }
      })
    }

    // Use a transaction to ensure atomicity for regular designs
    return db.transaction(async (tx) => {
      await validateParent(tx)

      // 1. Insert design
      const design = takeFirst(
        await tx
          .insert(designs)
          .values({
            programId: validated.programId,
            name: validated.name,
            code: validated.code,
            description: validated.description,
            designType: designType,
            parentDesignId: validated.parentDesignId,
            cloneSourceDesignId: validated.cloneSourceDesignId,
            plannedQuantity: validated.plannedQuantity,
            attributes: validated.attributes || {},
            createdBy: userId,
          })
          .returning(),
      )

      await replaceDesignWorkflowPolicies(
        tx,
        design.id,
        validated.workflowPolicies,
        userId,
      )

      // 2. Create the main branch first, head unset. The old order created
      // the commit under a placeholder branchId (the design's id) and fixed
      // it up afterwards — the commits.branch_id FK now rejects that trick,
      // and FK-valid insert order needs no fixup row at all.
      const mainBranch = takeFirst(
        await tx
          .insert(branches)
          .values({
            designId: design.id,
            name: 'main',
            branchType: 'main',
            createdBy: userId,
          })
          .returning(),
      )

      // 3. Create the initial commit on the real branch
      const initialCommit = takeFirst(
        await tx
          .insert(commits)
          .values({
            designId: design.id,
            branchId: mainBranch.id,
            message: 'Initial commit',
            createdBy: userId,
          })
          .returning(),
      )

      // 4. Point the branch at its initial commit
      await tx
        .update(branches)
        .set({ headCommitId: initialCommit.id, baseCommitId: initialCommit.id })
        .where(eq(branches.id, mainBranch.id))
      mainBranch.headCommitId = initialCommit.id
      mainBranch.baseCommitId = initialCommit.id

      // 5. Update design with default branch
      const [updatedDesign] = await tx
        .update(designs)
        .set({ defaultBranchId: mainBranch.id })
        .where(eq(designs.id, design.id))
        .returning()

      if (!updatedDesign) {
        throw new NotFoundError('Design', design.id, { operation: 'create' })
      }

      // The same shape the family arm emits. This is also the one site where
      // the program id is in hand for free, which is what a consumer mirroring
      // the hierarchy needs and what `design.released` never carried.
      await publishDomainEvent(tx, DESIGN_CREATED, {
        actorId: userId,
        subject: { id: updatedDesign.id },
        context: {
          // From the inserted row rather than the updated one: the column is
          // nullable, but `create` always writes the validated program id, and
          // the insert's return type says so where the update's does not.
          programId: design.programId ?? undefined,
          designId: updatedDesign.id,
        },
        payload: {
          designId: updatedDesign.id,
          programId: design.programId,
          name: updatedDesign.name,
          code: updatedDesign.code,
          designType: updatedDesign.designType,
          parentDesignId: updatedDesign.parentDesignId,
          cloneSourceDesignId: updatedDesign.cloneSourceDesignId,
          mainBranchId: mainBranch.id,
          initialCommitId: initialCommit.id,
        },
      })

      return {
        ...updatedDesign,
        mainBranch,
        initialCommit,
        workflowPolicies: toDesignWorkflowPolicies(validated.workflowPolicies),
      }
    })
  }

  /**
   * Get design by ID
   */
  static async getById(id: string, tx?: TransactionClient) {
    const result = await (tx ?? db)
      .select()
      .from(designs)
      .where(eq(designs.id, id))
      .limit(1)

    const design = result.at(0)
    if (!design) return null
    return {
      ...design,
      workflowPolicies: await this.loadWorkflowPolicies(id, tx),
    }
  }

  /** The design's change-type -> workflow map, loaded from its policy rows. */
  private static async loadWorkflowPolicies(
    designId: string,
    tx?: TransactionClient,
  ): Promise<DesignWorkflowPolicies> {
    const rows = await (tx ?? db)
      .select({
        changeType: designWorkflowPolicies.changeType,
        workflowDefinitionId: designWorkflowPolicies.workflowDefinitionId,
      })
      .from(designWorkflowPolicies)
      .where(eq(designWorkflowPolicies.designId, designId))
    const policies: DesignWorkflowPolicies = {}
    for (const row of rows) {
      policies[row.changeType as ChangeOrderType] = row.workflowDefinitionId
    }
    return policies
  }

  /**
   * Get design by code (system-wide unique)
   */
  static async getByCode(code: string) {
    const result = await db
      .select()
      .from(designs)
      .where(eq(designs.code, code))
      .limit(1)

    return result.at(0) || null
  }

  /**
   * Update a design
   *
   * Whether the caller may change this design at all is the caller's gate to
   * have passed. What the update names beyond it is charged here, where every
   * caller passes: the program it would move to, and the family it would join.
   * Each only when it changes — the edit form re-sends both with every save.
   */
  static async update(id: string, data: UpdateDesignInput, userId: string) {
    const validated = designUpdateSchema.parse(data)

    const existing = await this.getById(id)
    if (!existing) {
      throw new NotFoundError('Design', id, { operation: 'update' })
    }

    const {
      workflowPolicies,
      programId = existing.programId,
      parentDesignId = existing.parentDesignId,
      ...designFields
    } = validated
    const moves = programId !== existing.programId
    const changesFamily = parentDesignId !== existing.parentDesignId

    if (moves || (changesFamily && parentDesignId)) {
      // Lazy: the access layer is built on this service.
      const { requireDesignMoveAuthority, requireDesignUpdateAuthority } =
        await import('../auth/design-authority')
      if (moves) await requireDesignMoveAuthority(userId, existing, programId)
      if (changesFamily && parentDesignId) {
        await requireDesignUpdateAuthority(userId, parentDesignId)
      }
    }

    await validateDesignWorkflowPolicies(
      validated.workflowPolicies,
      existing.workflowPolicies,
    )

    // Check for duplicate code if code is being changed (system-wide unique)
    if (validated.code && validated.code !== existing.code) {
      const duplicate = await db
        .select({ id: designs.id })
        .from(designs)
        .where(eq(designs.code, validated.code))
        .limit(1)

      if (duplicate.length > 0) {
        throw new ValidationError('Design code already exists', undefined, {
          field: 'code',
        })
      }
    }

    return db.transaction(async (tx) => {
      if (moves || changesFamily) {
        await this.assertPlacementHolds(tx, existing, {
          programId,
          parentDesignId,
        })
      }

      const updatedRows = await tx
        .update(designs)
        .set({
          ...designFields,
          // Only when they change: written back unchanged, they would undo a
          // move another request made since this one was read.
          ...(moves ? { programId } : {}),
          ...(changesFamily ? { parentDesignId } : {}),
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(designs.id, id))
        .returning()
      const updated = updatedRows.at(0)
      if (!updated) {
        throw new NotFoundError('Design', id, { operation: 'update' })
      }

      if (workflowPolicies !== undefined) {
        await replaceDesignWorkflowPolicies(tx, id, workflowPolicies, userId)
      }

      if (moves) {
        await publishDomainEvent(tx, DESIGN_PROGRAM_CHANGED, {
          actorId: userId,
          subject: { id },
          context: { designId: id, programId: programId ?? undefined },
          payload: {
            designId: id,
            code: updated.code,
            previousProgramId: existing.programId,
            programId,
          },
        })
      }

      return {
        ...updated,
        workflowPolicies:
          workflowPolicies === undefined
            ? toDesignWorkflowPolicies(existing.workflowPolicies)
            : toDesignWorkflowPolicies(workflowPolicies),
      }
    })
  }

  /**
   * Hold a design's row and assert that the program and family it is about to
   * be in go together: a design and its family are in the same program.
   *
   * `judged` is the row the caller's authority was decided on. A move away
   * from a program somebody else has moved the design out of since is a move
   * nobody authorized, so a row that changed under the request is a conflict.
   */
  private static async assertPlacementHolds(
    tx: TransactionClient,
    judged: Pick<
      typeof designs.$inferSelect,
      'id' | 'designType' | 'programId' | 'parentDesignId'
    >,
    next: { programId: string | null; parentDesignId: string | null },
  ): Promise<void> {
    const [current] = await tx
      .select({
        programId: designs.programId,
        parentDesignId: designs.parentDesignId,
      })
      .from(designs)
      .where(eq(designs.id, judged.id))
      // Not the stronger `update`: that waits for everyone creating an item in
      // the design, and is not granted while colleagues go on doing so
      .for('no key update')
    if (
      current?.programId !== judged.programId ||
      current.parentDesignId !== judged.parentDesignId
    ) {
      throw new ConflictError(
        'This design was moved while you were editing it. Reload and try again.',
      )
    }

    if (next.parentDesignId) {
      await this.validateParentDesign(
        next.parentDesignId,
        next.programId,
        judged.designType,
        tx,
      )
    }

    if (judged.designType === 'Family') {
      const members = await tx
        .select({ programId: designs.programId })
        .from(designs)
        .where(eq(designs.parentDesignId, judged.id))
      if (members.some((member) => member.programId !== next.programId)) {
        throw new ValidationError(
          'This family has designs in it, archived ones included. A family and its members are in the same program: take them out of it first.',
          undefined,
          { field: 'programId' },
        )
      }
    }
  }

  /**
   * Archive a design (soft delete)
   */
  static async archive(id: string, _userId: string) {
    const existing = await this.getById(id)
    if (!existing) {
      throw new NotFoundError('Design', id, { operation: 'archive' })
    }

    // Don't allow archiving the Standard Library
    if (existing.designType === 'Library') {
      throw new ValidationError('Cannot archive the Standard Library')
    }

    await db
      .update(designs)
      .set({ isArchived: true, updatedAt: new Date() })
      .where(eq(designs.id, id))
  }

  /**
   * List all designs (for cross-program authority)
   */
  static async listAll(filters?: DesignFilters) {
    const conditions: Array<ReturnType<typeof eq>> = []

    if (filters?.programId) {
      conditions.push(eq(designs.programId, filters.programId))
    }
    if (filters?.designType) {
      conditions.push(eq(designs.designType, filters.designType))
    }
    if (!filters?.includeArchived) {
      conditions.push(eq(designs.isArchived, false))
    }

    const limit = filters?.limit || 50
    const offset = filters?.offset || 0

    const result = await db
      .select()
      .from(designs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      // id tiebreaker: createdAt ties (rows inserted in one transaction share
      // now()) would otherwise make limit/offset pages overlap
      .orderBy(desc(designs.createdAt), desc(designs.id))
      .limit(limit)
      .offset(offset)

    return result
  }

  /**
   * List designs by program
   */
  static async listByProgram(programId: string) {
    return db
      .select()
      .from(designs)
      .where(
        and(eq(designs.programId, programId), eq(designs.isArchived, false)),
      )
      .orderBy(desc(designs.createdAt))
  }

  /**
   * List designs by multiple program IDs
   */
  static async listByProgramIds(programIds: Array<string>) {
    if (programIds.length === 0) {
      return []
    }

    return db
      .select()
      .from(designs)
      .where(
        and(
          inArray(designs.programId, programIds),
          eq(designs.isArchived, false),
        ),
      )
      .orderBy(desc(designs.createdAt))
  }

  /**
   * Every design id the given programs can reach, as one query.
   *
   * The membership arm plus the two program-less arms are exactly the design
   * arms of `AccessControlService.canAccessDesign`, so a list scoped with
   * these ids admits precisely the designs a per-id access check would.
   *
   * Archived designs are deliberately included: archiving retires a design,
   * it does not revoke access to it, and dropping them here would make the
   * items inside vanish from every scoped list.
   */
  static async listAccessibleIds(
    programIds: Array<string>,
  ): Promise<Array<string>> {
    const rows = await db
      .select({ id: designs.id })
      .from(designs)
      .where(
        programIds.length > 0
          ? or(
              inArray(designs.programId, programIds),
              isNull(designs.programId),
            )
          : isNull(designs.programId),
      )

    return rows.map((d) => d.id)
  }

  /**
   * List global libraries (designs with no program and type = 'library')
   * These are accessible to all authenticated users
   */
  static async listGlobalLibraries() {
    return db
      .select()
      .from(designs)
      .where(
        and(
          isNull(designs.programId),
          eq(designs.designType, 'Library'),
          eq(designs.isArchived, false),
        ),
      )
      .orderBy(desc(designs.createdAt))
  }

  /**
   * List unassigned designs (designs with no program and type = 'design')
   * These are accessible to all authenticated users until assigned to a program
   */
  static async listUnassigned() {
    return db
      .select()
      .from(designs)
      .where(
        and(
          isNull(designs.programId),
          eq(designs.designType, 'Engineering'),
          eq(designs.isArchived, false),
        ),
      )
      .orderBy(desc(designs.createdAt))
  }

  /**
   * Search designs with database-level filtering, sorting, and pagination
   * Supports global search, column filters, and access control
   */
  static async search(
    criteria: DesignSearchCriteria,
  ): Promise<DesignSearchResult> {
    const conditions: Array<SQL<unknown>> = []

    // A listing for someone to read: designs a switched-off feature module
    // owns (Manufacturing, without MES) are kept and left out.
    const moduleVisible = moduleVisibleDesignsCondition()
    if (moduleVisible) conditions.push(moduleVisible)

    // Archived filter (default: exclude archived)
    if (!criteria.includeArchived) {
      conditions.push(eq(designs.isArchived, false))
    }

    // Access control: filter by program IDs
    // null = admin (all programs), empty array = no access, array = specific programs
    if (criteria.programIds !== null) {
      const accessConditions: Array<SQL<unknown>> = []

      // User's programs
      if (criteria.programIds && criteria.programIds.length > 0) {
        accessConditions.push(inArray(designs.programId, criteria.programIds))
      }

      // Global libraries (no program, type=library)
      if (criteria.includeGlobalLibraries !== false) {
        accessConditions.push(
          and(
            isNull(designs.programId),
            eq(designs.designType, 'Library'),
          ) as SQL<unknown>,
        )
      }

      // Unassigned designs (no program, type=design)
      if (criteria.includeUnassigned !== false) {
        accessConditions.push(
          and(
            isNull(designs.programId),
            eq(designs.designType, 'Engineering'),
          ) as SQL<unknown>,
        )
      }

      if (accessConditions.length > 0) {
        conditions.push(or(...accessConditions) as SQL<unknown>)
      } else {
        // No access at all - return empty
        return { items: [], total: 0 }
      }
    }

    // Global search: ILIKE across code, name, description
    if (criteria.globalSearch && criteria.globalSearch.trim()) {
      const searchTerm = likeContains(criteria.globalSearch.trim())
      conditions.push(
        or(
          ilike(designs.code, searchTerm),
          ilike(designs.name, searchTerm),
          ilike(designs.description, searchTerm),
        ) as SQL<unknown>,
      )
    }

    // Column filters
    if (criteria.columnFilters) {
      for (const [columnId, filterValue] of Object.entries(
        criteria.columnFilters,
      )) {
        if (filterValue === '') continue

        const columnCondition = this.buildColumnFilterCondition(
          columnId,
          filterValue,
        )
        if (columnCondition) {
          conditions.push(columnCondition)
        }
      }
    }

    // Build ORDER BY clause
    const orderBy = this.buildOrderByClause(criteria)

    // Execute query with pagination
    const results = await db
      .select()
      .from(designs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(...orderBy)
      .limit(criteria.limit || 50)
      .offset(criteria.offset || 0)

    // Get total count with same conditions
    const [countResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(designs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)

    return {
      items: results,
      total: countResult!.count,
    }
  }

  /**
   * Build filter SQL for a specific column
   */
  private static buildColumnFilterCondition(
    columnId: string,
    filterValue: string | Array<string> | { min?: number; max?: number },
  ): SQL<unknown> | null {
    // Get column by ID
    const column = this.getColumnById(columnId)
    if (!column) return null

    // Text filter (ILIKE)
    if (typeof filterValue === 'string') {
      if (!filterValue.trim()) return null
      return ilike(column, likeContains(filterValue.trim()))
    }

    // Multi-select filter (IN)
    if (Array.isArray(filterValue)) {
      if (filterValue.length === 0) return null
      return inArray(column, filterValue)
    }

    return null
  }

  /**
   * Get a database column by its ID for filtering/sorting
   */
  private static getColumnById(columnId: string) {
    switch (columnId) {
      case 'code':
        return designs.code
      case 'name':
        return designs.name
      case 'description':
        return designs.description
      case 'designType':
        return designs.designType
      case 'programId':
        return designs.programId
      case 'createdAt':
        return designs.createdAt
      case 'updatedAt':
        return designs.updatedAt
      default:
        return null
    }
  }

  /**
   * Build ORDER BY clause based on sort criteria
   */
  private static buildOrderByClause(
    criteria: DesignSearchCriteria,
  ): Array<SQL<unknown>> {
    if (!criteria.sortField) {
      // Default sort: createdAt descending
      return paginatedOrderBy(desc(designs.createdAt), designs.id)
    }

    const direction = criteria.sortDirection === 'asc' ? asc : desc
    const column = this.getColumnById(criteria.sortField)

    if (column) {
      return paginatedOrderBy(direction(column), designs.id)
    }

    // Fallback to default sort. `created_at` is the transaction timestamp, so
    // a bulk import writes a whole run of designs sharing it — the same tie
    // the paged query 200 lines above already carries an explicit `desc(id)`
    // for, and this method did not.
    return paginatedOrderBy(desc(designs.createdAt), designs.id)
  }

  // ============================================================================
  // Branch Operations
  // ============================================================================

  /**
   * Get all branches for a design
   */
  static async getBranches(designId: string, includeArchived = false) {
    const design = await this.getById(designId)
    if (!design) {
      throw new NotFoundError('Design', designId, { operation: 'getBranches' })
    }

    const conditions = [eq(branches.designId, designId)]
    if (!includeArchived) {
      conditions.push(eq(branches.isArchived, false))
    }

    return db
      .select()
      .from(branches)
      .where(and(...conditions))
      .orderBy(desc(branches.createdAt))
  }

  /**
   * Get the default (main) branch for a design
   */
  static async getDefaultBranch(designId: string, tx?: TransactionClient) {
    const design = await this.getById(designId, tx)
    if (!design) {
      throw new NotFoundError('Design', designId, {
        operation: 'getDefaultBranch',
      })
    }

    if (!design.defaultBranchId) {
      return null
    }

    const result = await (tx ?? db)
      .select()
      .from(branches)
      .where(eq(branches.id, design.defaultBranchId))
      .limit(1)

    return result.at(0) || null
  }

  /**
   * Get a branch by ID
   */
  static async getBranch(branchId: string) {
    const result = await db
      .select()
      .from(branches)
      .where(eq(branches.id, branchId))
      .limit(1)

    return result.at(0) || null
  }

  // ============================================================================
  // Protection Status
  // ============================================================================

  /**
   * Get the protection status of a design.
   * Determines whether design is in pre-release or post-release phase.
   *
   * The verdict is `BranchService.isMainBranchProtected`, not a second opinion
   * derived here. This method used to decide it itself by counting rows whose
   * state was the literal `'Released'`, which broke both ways against the
   * policy that actually governs writes: it read as post-release for a Free
   * type that happens to name a state 'Released' (nothing about it protects
   * main), and as pre-release for a design whose released items had all been
   * superseded or obsoleted — main is protected there, so every create form
   * this feeds offered a main-branch create the write would then refuse. The
   * counts below classify by each type's released family for the same reason;
   * `draftItemCount` is therefore everything not in that family, which is what
   * its one consumer ("N draft item(s) ready for release") means by it.
   *
   * `isMainBranchProtected` and `phase` keep their v1 meaning under either
   * branch-protection scope — main is under change control once anything is
   * released. `branchProtectionScope` (additive) says what that protects: the
   * whole design, or only released items and the structure beneath them.
   */
  static async getProtectionStatus(designId: string): Promise<{
    designId: string
    phase: 'pre-release' | 'post-release'
    hasReleasedItems: boolean
    releasedItemCount: number
    draftItemCount: number
    totalItemCount: number
    isMainBranchProtected: boolean
    branchProtectionScope: BranchProtectionScope
  }> {
    const design = await this.getById(designId)
    if (!design) {
      throw new NotFoundError('Design', designId, {
        operation: 'getProtectionStatus',
      })
    }

    // Imported lazily: BranchService imports this module, so a static import
    // here would close the cycle.
    const [{ BranchService }, { LifecycleService }] = await Promise.all([
      import('./BranchService'),
      import('./LifecycleService'),
    ])

    // Grouped by type as well as state — "is this state released?" is a
    // question only the item's own lifecycle can answer.
    const stateCounts = await db
      .select({
        itemType: items.itemType,
        state: items.state,
        count: sql<number>`count(*)::int`,
      })
      .from(items)
      .where(and(eq(items.designId, designId), notDeleted()))
      .groupBy(items.itemType, items.state)

    const familyByType = new Map<string, Array<string>>()
    let releasedItemCount = 0
    let draftItemCount = 0
    let totalItemCount = 0

    for (const row of stateCounts) {
      totalItemCount += row.count
      let family = familyByType.get(row.itemType)
      if (!family) {
        family = await LifecycleService.getReleasedFamilyStates(row.itemType)
        familyByType.set(row.itemType, family)
      }
      if (family.includes(row.state)) {
        releasedItemCount += row.count
      } else {
        draftItemCount += row.count
      }
    }

    const isMainBranchProtected =
      await BranchService.isMainBranchProtected(designId)
    const branchProtectionScope =
      await BranchService.getBranchProtectionScope(designId)

    return {
      designId,
      phase: isMainBranchProtected ? 'post-release' : 'pre-release',
      hasReleasedItems: isMainBranchProtected,
      releasedItemCount,
      draftItemCount,
      totalItemCount,
      isMainBranchProtected,
      branchProtectionScope,
    }
  }

  // ============================================================================
  // Tag Operations
  // ============================================================================

  /**
   * Create a tag (baseline) for a design
   */
  static async createTag(
    designId: string,
    data: CreateTagInput,
    userId: string,
  ) {
    const validated = tagCreateSchema.parse(data)

    const design = await this.getById(designId)
    if (!design) {
      throw new NotFoundError('Design', designId, { operation: 'createTag' })
    }

    // Check for duplicate tag name
    const existing = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.designId, designId), eq(tags.name, validated.name)))
      .limit(1)

    if (existing.length > 0) {
      throw new ValidationError(
        'Tag name already exists for this design',
        undefined,
        {
          field: 'name',
        },
      )
    }

    // Get the HEAD commit of the main branch
    const mainBranch = await this.getDefaultBranch(designId)
    if (!mainBranch || !mainBranch.headCommitId) {
      throw new ValidationError('Design has no main branch or commits')
    }

    const tag = takeFirst(
      await db
        .insert(tags)
        .values({
          designId,
          name: validated.name,
          description: validated.description,
          commitId: mainBranch.headCommitId,
          tagType: validated.tagType,
          createdBy: userId,
        })
        .returning(),
    )

    return tag
  }

  /**
   * List all tags for a design
   */
  static async listTags(designId: string) {
    const design = await this.getById(designId)
    if (!design) {
      throw new NotFoundError('Design', designId, { operation: 'listTags' })
    }

    return db
      .select()
      .from(tags)
      .where(eq(tags.designId, designId))
      .orderBy(desc(tags.createdAt))
  }

  /**
   * Get a tag by ID
   */
  static async getTag(tagId: string) {
    const result = await db
      .select()
      .from(tags)
      .where(eq(tags.id, tagId))
      .limit(1)

    return result.at(0) || null
  }

  /**
   * Delete a tag by ID
   */
  static async deleteTag(tagId: string) {
    const tag = await this.getTag(tagId)
    if (!tag) {
      throw new NotFoundError('Tag', tagId)
    }

    await db.delete(tags).where(eq(tags.id, tagId))

    return { success: true }
  }

  // ============================================================================
  // Standard Library
  // ============================================================================

  /**
   * Create the Standard Library (global, accessible to all users)
   */
  static async createStandardLibrary(userId: string) {
    // Check if Standard Library already exists
    const existing = await this.getStandardLibrary()
    if (existing) {
      throw new ValidationError('Standard Library already exists')
    }

    // Create the Standard Library design
    const result = await this.create(
      {
        programId: null, // Not associated with any program (global)
        name: 'Standard Library',
        code: 'STD-LIB',
        description:
          'Global standard parts and components accessible to all users',
        designType: 'Library',
      },
      userId,
    )

    return result
  }

  /**
   * Get the Standard Library (global)
   */
  static async getStandardLibrary() {
    const library = await db
      .select()
      .from(designs)
      .where(
        and(
          isNull(designs.programId),
          eq(designs.designType, 'Library'),
          eq(designs.code, 'STD-LIB'),
        ),
      )
      .limit(1)

    return library.at(0) || null
  }

  /**
   * IDs of every library a part can be drawn from: each non-archived
   * `Library` design, the Standard Library and user-created ones alike.
   *
   * This is what a `library` search scope means. STD-LIB is the default
   * catch-all, not the only library — BOM writes already accept a target in
   * any `Library` design (`ItemRelationshipService.assertBomTargetScope`), so
   * a picker that searched STD-LIB alone could never offer parts the server
   * would take.
   *
   * Not filtered by program here. Searches apply the caller's access scope
   * separately, so a library in a program the caller is not a member of is
   * listed but contributes nothing they cannot already read.
   */
  static async listLibraryIds(): Promise<Array<string>> {
    const rows = await db
      .select({ id: designs.id })
      .from(designs)
      .where(
        and(eq(designs.designType, 'Library'), eq(designs.isArchived, false)),
      )

    return rows.map((row) => row.id)
  }

  // ============================================================================
  // Design Hierarchy (Family Support)
  // ============================================================================

  /**
   * Get member designs of a family
   * Returns child designs with item count and release status
   */
  static async getMembers(familyId: string) {
    const family = await this.getById(familyId)
    if (!family) {
      throw new NotFoundError('Design', familyId, { operation: 'getMembers' })
    }

    if (family.designType !== 'Family') {
      throw new ValidationError(
        'Only family designs can have members',
        undefined,
        {
          field: 'designType',
        },
      )
    }

    // Get child designs
    const children = await db
      .select()
      .from(designs)
      .where(
        and(
          eq(designs.parentDesignId, familyId),
          eq(designs.isArchived, false),
        ),
      )
      .orderBy(designs.code)

    // Get item counts and release status for each child
    const membersWithCounts = await Promise.all(
      children.map(async (child) => {
        // Count items
        const [countResult] = await db
          .select({
            totalCount: sql<number>`count(*)::int`,
            releasedCount: sql<number>`count(*) filter (where ${items.state} = 'Released')::int`,
          })
          .from(items)
          .where(eq(items.designId, child.id))

        // Get latest tag
        const [latestTag] = await db
          .select({ name: tags.name })
          .from(tags)
          .where(eq(tags.designId, child.id))
          .orderBy(desc(tags.createdAt))
          .limit(1)

        return {
          ...child,
          itemCount: countResult!.totalCount,
          hasReleases: countResult!.releasedCount > 0,
          latestTag: latestTag?.name ?? null,
        }
      }),
    )

    return membersWithCounts
  }

  /**
   * Set or change the parent family of a design
   *
   * The person must be able to change both: joining a family is an edit of
   * the design and of the family it joins.
   */
  static async setParent(
    designId: string,
    parentDesignId: string | null,
    userId: string,
  ) {
    const design = await this.getById(designId)
    if (!design) {
      throw new NotFoundError('Design', designId, { operation: 'setParent' })
    }

    // Can't set parent to self
    if (parentDesignId === designId) {
      throw new ValidationError('Design cannot be its own parent', undefined, {
        field: 'parentDesignId',
      })
    }

    // Lazy: the access layer is built on this service.
    const { requireDesignUpdateAuthority } =
      await import('../auth/design-authority')
    await requireDesignUpdateAuthority(userId, designId)

    return this.update(designId, { parentDesignId }, userId)
  }

  /**
   * Remove a design from its family (sets parentDesignId to null)
   */
  static async removeFromFamily(designId: string, userId: string) {
    return this.setParent(designId, null, userId)
  }

  /**
   * List designs with hierarchy structure
   * Returns families with their children nested, plus standalone designs
   */
  static async listWithHierarchy(filters?: DesignFilters) {
    const conditions: Array<ReturnType<typeof eq>> = []

    if (filters?.programId) {
      conditions.push(eq(designs.programId, filters.programId))
    }
    if (filters?.designType) {
      conditions.push(eq(designs.designType, filters.designType))
    }
    if (!filters?.includeArchived) {
      conditions.push(eq(designs.isArchived, false))
    }

    // Get all designs — less those a switched-off feature module owns.
    const allDesigns = await db
      .select()
      .from(designs)
      .where(and(...conditions, moduleVisibleDesignsCondition()))
      .orderBy(designs.code)

    // Build hierarchy
    const families = allDesigns.filter((d) => d.designType === 'Family')
    const childrenByParent = new Map<string, typeof allDesigns>()
    const standaloneDesigns: typeof allDesigns = []

    for (const design of allDesigns) {
      if (design.designType === 'Family') continue

      if (design.parentDesignId) {
        const children = childrenByParent.get(design.parentDesignId) || []
        children.push(design)
        childrenByParent.set(design.parentDesignId, children)
      } else {
        standaloneDesigns.push(design)
      }
    }

    // Build result with nested structure
    const result = [
      ...families.map((family) => ({
        ...family,
        children: childrenByParent.get(family.id) || [],
      })),
      ...standaloneDesigns.map((design) => ({
        ...design,
        children: [],
      })),
    ]

    // Apply pagination
    const offset = filters?.offset || 0
    const limit = filters?.limit || 100
    return result.slice(offset, offset + limit)
  }

  /**
   * Get families available for a design to join
   * Filters to families in the same program
   *
   * `accessDesignIds` is the caller's reach and is **required**, the same
   * shape `PhysicalPartService.search` uses and for the same reason: while it
   * was absent this method filtered on nothing but the `programId` handed to
   * it from the query string, so naming any program id returned that
   * program's family designs — their names, codes and descriptions — to any
   * authenticated caller. Requiring the argument means a future caller has to
   * state its scope rather than inherit "everything" by omitting it.
   *
   * `null` is cross-program authority, matching
   * `AccessControlService.getAccessibleDesignIds`. `[]` is not null: it says
   * the caller reaches no design, and `inArray(col, [])` compiles to `false`,
   * so it correctly yields nothing. A `.length > 0` guard here would skip the
   * filter for exactly the caller with the least reach.
   *
   * The program-less branch is bounded by the same list rather than left
   * open. That is not a narrowing in practice — `listAccessibleIds` always
   * includes every design carrying no program, because those are readable by
   * every authenticated user — but it means both branches are drawn on one
   * expression instead of one being scoped and the other trusted.
   */
  static async getAvailableFamilies(
    programId: string | null,
    accessDesignIds: Array<string> | null,
  ) {
    const conditions = [
      eq(designs.designType, 'Family'),
      eq(designs.isArchived, false),
    ]

    if (accessDesignIds) {
      conditions.push(inArray(designs.id, accessDesignIds))
    }

    if (programId) {
      conditions.push(eq(designs.programId, programId))
    } else {
      conditions.push(isNull(designs.programId))
    }

    return db
      .select()
      .from(designs)
      .where(and(...conditions))
      .orderBy(designs.code)
  }
}
