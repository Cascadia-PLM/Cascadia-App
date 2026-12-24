// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ImpactAssessmentService } from './services/ImpactAssessmentService'
import type {
  CrossDesignImpact,
  WhereUsedNode,
} from './services/ImpactAssessmentService'
import { AccessControlService } from '@/auth/AccessControlService'

/**
 * Where an item is used, as one caller may see it.
 *
 * A part is used across designs — a library part in most of them — and
 * `ImpactAssessmentService.findWhereUsed` follows every one: it is what a
 * change is judged by, and a change reaches an assembly whether or not the
 * person making it can open its program. A reader is owed less. The request is
 * charged for the item asked about, and that says nothing about the assemblies
 * above it.
 *
 * So an assembly in a design the caller cannot open is left out, and so is its
 * master id from the `path` of any assembly reached through it. That something
 * was left out is one flag, never a count, the rule a structure read follows
 * downwards (`withholdUnreadableNodes`).
 */
export async function findWhereUsedForViewer(
  itemId: string,
  userId: string,
  options: { maxDepth?: number } = {},
): Promise<{ whereUsed: Array<WhereUsedNode>; hasRestricted: boolean }> {
  const all = await ImpactAssessmentService.findWhereUsed(itemId, options)
  // Null is cross-program authority, from which nothing is withheld
  const readableIds = await AccessControlService.getAccessibleDesignIds(userId)
  if (readableIds === null) return { whereUsed: all, hasRestricted: false }

  const readable = new Set(readableIds)
  const isReadable = (node: WhereUsedNode) =>
    !node.designId || readable.has(node.designId)
  const withheld = new Set(
    all.filter((node) => !isReadable(node)).map((node) => node.masterId),
  )

  return {
    whereUsed: all.filter(isReadable).map((node) => ({
      ...node,
      path: node.path.filter((masterId) => !withheld.has(masterId)),
    })),
    hasRestricted: withheld.size > 0,
  }
}

/**
 * The other designs a change reaches, as one reader of its impact report may
 * see them. The report is one per change order and judges the change against
 * every design; a design holding a copy of the part need not be linked to the
 * change order, so reaching all of that says nothing about this one.
 */
export async function crossDesignImpactsForViewer(
  impacts: Array<CrossDesignImpact>,
  userId: string,
): Promise<{
  crossDesignImpacts: Array<CrossDesignImpact>
  hasRestricted: boolean
}> {
  const readableIds = await AccessControlService.getAccessibleDesignIds(userId)
  if (readableIds === null) {
    return { crossDesignImpacts: impacts, hasRestricted: false }
  }
  const readable = new Set(readableIds)
  const shown = impacts.filter((impact) => readable.has(impact.designId))
  return {
    crossDesignImpacts: shown,
    hasRestricted: shown.length < impacts.length,
  }
}
