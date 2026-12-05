// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Who is told, synchronously, that a change-order branch merged into a
 * design's main.
 *
 * A module that derives something from a design — a manufacturing BOM, say —
 * has to learn that its source moved at the one point that knows an
 * engineering change actually released. This is that point's seam: an
 * observer runs once per merged design, after the merge committed, with what
 * the merge changed.
 *
 * **Not a general release hook.** Reacting to a release belongs to a
 * `consumed` extension on `design.released`, which is durable and covers
 * every release arm. This seam exists for the one consumer that could not
 * move there yet, for the reasons recorded at its call site in
 * `ChangeOrderMergeService`: it is read back immediately after the release,
 * and its row shape is not the event's payload. Like that call always was,
 * it sits on the branch-merge path only.
 *
 * An observer's failure is logged and never blocks or rolls back the release
 * it describes.
 */

import type { UpstreamChangeItem } from '@cascadia/commons/thread/upstream'

export interface MergedDesignContext {
  designId: string
  mergeCommitId: string
  changeOrderId: string
  /** Per-item outcome of the merge: masterIds, revisions, change types. */
  changedItems: Array<UpstreamChangeItem>
}

export interface MergedDesignObserver {
  /** Identifies the observer in logs. */
  name: string
  /** Returns how many downstream records it wrote, for the log line. */
  afterMerge: (context: MergedDesignContext) => Promise<number>
}

const observers: Array<MergedDesignObserver> = []

/** Register an observer. Called from a module's data-layer registration. */
export function registerMergedDesignObserver(
  observer: MergedDesignObserver,
): void {
  if (observers.some((existing) => existing.name === observer.name)) return
  observers.push(observer)
}

export function mergedDesignObservers(): ReadonlyArray<MergedDesignObserver> {
  return observers
}
