// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type {
  QualificationContribution,
  QualificationRow,
  QualificationScope,
} from '@cascadia/commons/services/types/qualification'
import { db } from '@/db'
import { itemRelationships, items } from '@/db/schema'
import { NotFoundError, ValidationError } from '@/errors'
import { serviceLogger } from '@/logging/logger'
import { REQUIREMENTS_MODULE } from '@/requirements/definitions'
import { isModuleEnabled } from '@/modules/enablement'
import {
  EVIDENCES_RELATIONSHIP,
  SATISFIES_RELATIONSHIP,
} from '@/requirements/relationships'
import { resolveLineTargets } from '@/services/foreign-drafts'
import { ThreadCacheService } from '@/services/ThreadCacheService'

/**
 * Qualification evidence: where this module meets manufacturing execution.
 *
 * An `Evidences` edge asserts, by a human, that a physical instance's
 * documentation satisfies a requirement — e.g. "this feedstock lot's mill
 * cert covers REQ-000012". Edge convention holds: the PhysicalPart
 * (operational) is the source; the Requirement version row is the target.
 *
 * `qualificationFor` is what the work order's rollup asks of this module:
 * every requirement flowing in via the built part and consumed materials
 * (SATISFIES edges), marked satisfied where evidence exists. Assertion is
 * human; the system tracks and flags — no automated cert parsing.
 */

export const addEvidenceSchema = z.object({
  requirementId: z.string().uuid({ message: 'Requirement is required' }),
  note: z.string().max(2000).optional(),
})

export interface EvidenceLink {
  edgeId: string
  requirementItemId: string
  requirementMasterId: string
  requirementNumber: string
  requirementName: string | null
  note: string | null
  createdAt: Date
  createdBy: string
}

export class EvidenceService {
  /** Assert that a physical instance's documents evidence a requirement. */
  static async addEvidence(
    physicalPartItemId: string,
    requirementId: string,
    userId: string,
    note?: string,
  ): Promise<EvidenceLink> {
    const [pp] = await db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.id, physicalPartItemId),
          eq(items.itemType, 'PhysicalPart'),
        ),
      )
      .limit(1)
    if (!pp) throw new NotFoundError('PhysicalPart', physicalPartItemId)

    const [req] = await db
      .select({ id: items.id })
      .from(items)
      .where(
        and(eq(items.id, requirementId), eq(items.itemType, 'Requirement')),
      )
      .limit(1)
    if (!req) throw new NotFoundError('Requirement', requirementId)
    const [targetId = requirementId] = await resolveLineTargets([
      {
        sourceId: physicalPartItemId,
        targetId: requirementId,
        relationshipType: EVIDENCES_RELATIONSHIP,
      },
    ])

    const [existing] = await db
      .select({ id: itemRelationships.id })
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, physicalPartItemId),
          eq(itemRelationships.targetId, targetId),
          eq(itemRelationships.relationshipType, EVIDENCES_RELATIONSHIP),
        ),
      )
      .limit(1)
    if (existing) {
      throw new ValidationError(
        'This instance already evidences that requirement',
      )
    }

    await db.insert(itemRelationships).values({
      sourceId: physicalPartItemId,
      targetId,
      relationshipType: EVIDENCES_RELATIONSHIP,
      metadata: note ? { note } : null,
      createdBy: userId,
    })

    // Awaited so the evidence dialog's thread refresh reads its own write;
    // failure-tolerant — a stale cache is never worth failing the assertion.
    try {
      await ThreadCacheService.invalidateForRelationship(
        physicalPartItemId,
        targetId,
      )
    } catch (err) {
      serviceLogger.warn({ err }, 'Failed to invalidate thread cache')
    }

    const links = await this.listEvidence(physicalPartItemId)
    return links.find((l) => l.requirementItemId === targetId)!
  }

  static async removeEvidence(
    physicalPartItemId: string,
    edgeId: string,
  ): Promise<void> {
    const deleted = await db
      .delete(itemRelationships)
      .where(
        and(
          eq(itemRelationships.id, edgeId),
          eq(itemRelationships.sourceId, physicalPartItemId),
          eq(itemRelationships.relationshipType, EVIDENCES_RELATIONSHIP),
        ),
      )
      .returning({ targetId: itemRelationships.targetId })
    const removed = deleted[0]
    if (!removed) throw new NotFoundError('Evidence link', edgeId)

    try {
      await ThreadCacheService.invalidateForRelationship(
        physicalPartItemId,
        removed.targetId,
      )
    } catch (err) {
      serviceLogger.warn({ err }, 'Failed to invalidate thread cache')
    }
  }

  static async listEvidence(
    physicalPartItemId: string,
  ): Promise<Array<EvidenceLink>> {
    const rows = await db
      .select({
        edgeId: itemRelationships.id,
        metadata: itemRelationships.metadata,
        createdAt: itemRelationships.createdAt,
        createdBy: itemRelationships.createdBy,
        requirementItemId: items.id,
        requirementMasterId: items.masterId,
        requirementNumber: items.itemNumber,
        requirementName: items.name,
      })
      .from(itemRelationships)
      .innerJoin(items, eq(itemRelationships.targetId, items.id))
      .where(
        and(
          eq(itemRelationships.sourceId, physicalPartItemId),
          eq(itemRelationships.relationshipType, EVIDENCES_RELATIONSHIP),
        ),
      )
      .orderBy(itemRelationships.createdAt)

    return rows.map((r) => ({
      edgeId: r.edgeId,
      requirementItemId: r.requirementItemId,
      requirementMasterId: r.requirementMasterId,
      requirementNumber: r.requirementNumber,
      requirementName: r.requirementName,
      note: ((r.metadata as { note?: string } | null)?.note ?? null) || null,
      createdAt: r.createdAt,
      createdBy: r.createdBy,
    }))
  }

  /**
   * The requirements a work order's scope brings in, and the evidence its
   * consumed instances carry for them. Nothing when the deployment has the
   * module switched off: the rollup is then only the gap list.
   */
  static async qualificationFor(
    scope: QualificationScope,
  ): Promise<QualificationContribution> {
    if (!isModuleEnabled(REQUIREMENTS_MODULE)) {
      return { rows: [], evidencedInstanceIds: [] }
    }

    // Requirements linked from any in-scope part version
    const satisfiesEdges = await db
      .select({
        sourceId: itemRelationships.sourceId,
        requirementItemId: items.id,
        requirementMasterId: items.masterId,
        requirementNumber: items.itemNumber,
        requirementName: items.name,
      })
      .from(itemRelationships)
      .innerJoin(items, eq(itemRelationships.targetId, items.id))
      .where(
        and(
          inArray(
            itemRelationships.sourceId,
            scope.partVersions.map((v) => v.id),
          ),
          eq(itemRelationships.relationshipType, SATISFIES_RELATIONSHIP),
          eq(items.itemType, 'Requirement'),
        ),
      )

    // Evidence from the consumed physical instances
    const consumedIds = scope.consumed.map((c) => c.itemId)
    const evidenceEdges =
      consumedIds.length > 0
        ? await db
            .select({
              sourceId: itemRelationships.sourceId,
              metadata: itemRelationships.metadata,
              requirementMasterId: items.masterId,
            })
            .from(itemRelationships)
            .innerJoin(items, eq(itemRelationships.targetId, items.id))
            .where(
              and(
                inArray(itemRelationships.sourceId, consumedIds),
                eq(itemRelationships.relationshipType, EVIDENCES_RELATIONSHIP),
              ),
            )
        : []

    const consumedById = new Map(scope.consumed.map((c) => [c.itemId, c]))
    const viaByVersionId = new Map(scope.partVersions.map((v) => [v.id, v]))

    // One row per requirement lineage; evidence matches on requirement master
    const rowsByMaster = new Map<string, QualificationRow>()
    for (const edge of satisfiesEdges) {
      if (rowsByMaster.has(edge.requirementMasterId)) continue
      const via = viaByVersionId.get(edge.sourceId)
      const evidence = evidenceEdges
        .filter((e) => e.requirementMasterId === edge.requirementMasterId)
        .map((e) => {
          const instance = consumedById.get(e.sourceId)
          return {
            physicalPartItemId: e.sourceId,
            physicalPartNumber: instance?.physicalPartNumber ?? '',
            serialNumber: instance?.serialNumber ?? null,
            lotNumber: instance?.lotNumber ?? null,
            note:
              ((e.metadata as { note?: string } | null)?.note ?? null) || null,
          }
        })
      rowsByMaster.set(edge.requirementMasterId, {
        requirementMasterId: edge.requirementMasterId,
        requirementItemId: edge.requirementItemId,
        requirementNumber: edge.requirementNumber,
        requirementName: edge.requirementName,
        viaPartNumber: via?.itemNumber ?? null,
        viaPartName: via?.name ?? null,
        satisfied: evidence.length > 0,
        evidence,
      })
    }

    return {
      rows: [...rowsByMaster.values()],
      evidencedInstanceIds: [...new Set(evidenceEdges.map((e) => e.sourceId))],
    }
  }
}
