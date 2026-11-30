// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where a session's generated files are registered.
 *
 * There are two answers, and which one applies is a fact about the session,
 * not about the stage asking:
 *
 * - A session that has not been materialized has no items. Its files are
 *   staged against the session and the BOM node they are for, and
 *   materialization — its last stage — attaches them to the items it creates.
 * - A session that carries a `materializationResult` while its CAD is still
 *   being generated was created when materialization came straight after the
 *   BOM. Its items exist, so its files go onto them, on the branch they were
 *   created on, exactly as they did then. Such sessions must keep resuming.
 *
 * The CAD stage, the assembly stage and part regeneration all ask here, so
 * one session cannot have its parts staged and its assemblies attached.
 */

import { resolveSessionBranchId } from './session-branch'
import type { BomNodeDraft, DesignArtifacts } from './types'
import type { GeneratedFileTarget } from '@/cad-generation/types'

export interface SessionFileTargets {
  /** Set when files are staged against the session. */
  sessionId?: string
  /** tempId → itemId, when files are attached to already-created items. */
  tempIdToItemId?: Map<string, string>
  /** The branch those items live on. */
  branchId?: string
}

export async function sessionFileTargets(
  sessionId: string,
  artifacts: DesignArtifacts,
): Promise<SessionFileTargets> {
  const result = artifacts.materializationResult
  if (!result) return { sessionId }

  const tempIdToItemId = new Map<string, string>()
  for (const item of result.createdItems) {
    tempIdToItemId.set(item.tempId, item.itemId)
  }
  // Best effort: a part the agent generates can still be attached without a
  // branch, and the paths that cannot say so themselves.
  const branchId = await resolveSessionBranchId(result).catch(() => undefined)
  return { tempIdToItemId, branchId }
}

/**
 * The target for an assembly node's composed STEP, or null when there is
 * nowhere to attach one. An attached assembly may be an item the session
 * reused rather than created, hence the fallback to `existingItemId`; a vault
 * file needs a branch, so without one there is no target either.
 */
export function assemblyFileTarget(
  targets: SessionFileTargets,
  node: BomNodeDraft,
): GeneratedFileTarget | null {
  if (targets.sessionId) {
    return { sessionId: targets.sessionId, nodeTempId: node.tempId }
  }
  const itemId = targets.tempIdToItemId?.get(node.tempId) ?? node.existingItemId
  return itemId && targets.branchId
    ? { itemId, branchId: targets.branchId }
    : null
}
