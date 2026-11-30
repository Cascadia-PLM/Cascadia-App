// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which branch a session's generated files belong on.
 *
 * Materialization has three modes and they do not all create an ECO. The CAD
 * and assembly stages each resolved "the branch" from the ECO alone, so a
 * session that created its own design — the from-scratch case, and the common
 * one — had no branch at all: parametric and mechanism parts failed with
 * "branchId and userId required", and every assembly fell back to
 * `code_only`, plan and script but no STEP. Only the FreeCAD agent, which
 * treats the branch as optional, produced geometry.
 *
 * - `eco_required`: the ECO's branch for the session's design.
 * - `create_design` / `add_to_design`: the items were created on the design's
 *   `main`, so that is where their files go.
 */

import { and, eq } from 'drizzle-orm'
import type { MaterializationResult } from './types'
import { db } from '@/db'
import { changeOrderDesigns } from '@/db/schema/items'
import { BranchService } from '@/services/BranchService'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function resolveSessionBranchId(
  result: Pick<MaterializationResult, 'designId' | 'ecoId'> | undefined,
): Promise<string | undefined> {
  if (!result) return undefined
  // Never send a malformed id to the database: inside a caller's transaction
  // a failed statement aborts everything after it, which is a far worse
  // outcome than "no branch" for what is a best-effort lookup.
  if (!UUID.test(result.designId)) return undefined

  if (result.ecoId && UUID.test(result.ecoId)) {
    // Scoped to this design: one ECO can carry several, each on its own branch.
    const [forDesign] = await db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(
        and(
          eq(changeOrderDesigns.changeOrderId, result.ecoId),
          eq(changeOrderDesigns.designId, result.designId),
        ),
      )
      .limit(1)
    if (forDesign?.branchId) return forDesign.branchId
  }

  const main = await BranchService.getMainBranch(result.designId)
  return main?.id ?? undefined
}
