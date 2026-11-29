// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, inArray } from 'drizzle-orm'
import { collectAssemblyPartIds } from '@cascadia/commons/items/work-instruction-assembly'
import {
  cadFileExtension,
  isViewableCadFile,
  pickDefaultCadFile,
} from '@cascadia/commons/vault/cad-model-choice'
import type { ResolvedAssemblyModels } from '@cascadia/commons/items/work-instruction-assembly'
import { AccessControlService } from '@/auth/AccessControlService'
import { db } from '@/db'
import { notDeleted } from '@/db/filters'
import { items } from '@/db/schema'
import { followSupersededRows } from '@/items/version-lineage'
import { FileService } from '@/vault/services/FileService'

/**
 * Resolves the parts an assembly step names to the model each one currently
 * shows.
 *
 * An assembly block stores part item ids, not files: a step authored against
 * revision A should draw revision B's geometry once B is released, exactly as
 * a parametric block reads the part's current weight. So the file is chosen
 * when the step is shown — from the part's own page's rule
 * (`pickDefaultCadFile`), over the files that page lists on main.
 *
 * Unlike a parametric value, a model is a file the caller then downloads, and
 * the download checks access to the part. A part in a program the caller is
 * not a member of therefore resolves to `null` here rather than to a file id
 * that would answer 403 — and its file name is not disclosed either.
 */
export class AssemblyModelResolutionService {
  /**
   * `partId` → model, for every part named by an assembly block in `steps`.
   *
   * Works on any step-shaped content, so a traveler line's frozen snapshot
   * resolves the same way a live template does: the snapshot freezes the
   * procedure, not the geometry it points at.
   *
   * A fixed number of queries however many parts there are, apart from one
   * access check per distinct design.
   */
  static async resolveSteps(
    userId: string,
    steps: ReadonlyArray<{ content: unknown }>,
  ): Promise<ResolvedAssemblyModels> {
    const partIds = collectAssemblyPartIds(steps)
    const resolved: ResolvedAssemblyModels = {}
    for (const partId of partIds) resolved[partId] = null
    if (partIds.length === 0) return resolved

    // A block keeps naming the revision it was authored against; the model
    // to show is the one on the revision that replaced it.
    const redirects = await followSupersededRows(partIds)
    const currentIdOf = (partId: string) => redirects.get(partId) ?? partId

    const rows = await db
      .select({
        id: items.id,
        designId: items.designId,
        itemType: items.itemType,
      })
      .from(items)
      .where(
        and(
          inArray(items.id, [...new Set(partIds.map(currentIdOf))]),
          notDeleted(),
        ),
      )

    // Only parts carry assembly geometry, and a part's reach is its design's —
    // the plain arm of `requireItemAccess`, asked once per design.
    const partRows = rows.filter((row) => row.itemType === 'Part')
    const designAccess = new Map<string, boolean>()
    for (const row of partRows) {
      if (!row.designId || designAccess.has(row.designId)) continue
      designAccess.set(
        row.designId,
        await AccessControlService.canAccessDesign(userId, row.designId),
      )
    }
    const readable = partRows.filter(
      (row) => !row.designId || designAccess.get(row.designId) === true,
    )

    const filesByItem = await FileService.listCadModelFilesOnMain(readable)

    for (const partId of partIds) {
      const files = filesByItem.get(currentIdOf(partId))
      if (!files) continue

      const chosen = pickDefaultCadFile(
        files
          .filter((file) => isViewableCadFile(file.originalFileName))
          .map((file) => ({
            fileId: file.id,
            fileName: file.originalFileName,
            fileType: cadFileExtension(file.originalFileName),
            isPrimaryModel: file.isPrimaryModel,
            hasColors: file.cadMetadata?.hasColors ?? false,
            source: 'direct' as const,
          })),
      )
      if (chosen) {
        resolved[partId] = {
          fileId: chosen.fileId,
          fileName: chosen.fileName,
          fileType: chosen.fileType,
        }
      }
    }

    return resolved
  }
}
