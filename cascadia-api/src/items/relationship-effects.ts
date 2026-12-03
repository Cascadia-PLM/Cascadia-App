// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { TransactionClient } from '@/db'

/**
 * What else has to change, in the same transaction, when an edge of a given
 * type is written or removed.
 *
 * The relationship service writes every edge the same way and knows nothing
 * of what one means. A module package that derives state from its edges — a
 * requirement's verification status from the test cases that verify it —
 * registers an effect here, and the service runs it wherever it writes or
 * deletes an edge of that type, whichever route asked.
 *
 * Inside the transaction on purpose: the derived state must be right if and
 * only if the edge is there.
 */
export interface RelationshipChange {
  cause: 'link' | 'unlink'
  /** Who made the change; null when the path has no single actor. */
  actorId: string | null
  /** The source item, when one edge changed; null for a batch. */
  sourceId: string | null
  /** The masters of the items the changed edges point at. */
  targetMasterIds: Array<string>
}

export type RelationshipEffect = (
  tx: TransactionClient,
  change: RelationshipChange,
) => Promise<void>

const effects = new Map<string, Array<RelationshipEffect>>()

/** Run `effect` whenever an edge of `relationshipType` is written or removed. */
export function registerRelationshipEffect(
  relationshipType: string,
  effect: RelationshipEffect,
): void {
  effects.set(relationshipType, [
    ...(effects.get(relationshipType) ?? []),
    effect,
  ])
}

/** Whether anything is registered for the type — lets a batch skip a lookup. */
export function hasRelationshipEffect(relationshipType: string): boolean {
  return effects.has(relationshipType)
}

export async function runRelationshipEffects(
  tx: TransactionClient,
  relationshipType: string,
  change: RelationshipChange,
): Promise<void> {
  if (change.targetMasterIds.length === 0) return
  for (const effect of effects.get(relationshipType) ?? []) {
    await effect(tx, change)
  }
}

/** Drop everything. Tests only. */
export function clearRelationshipEffects(): void {
  effects.clear()
}
