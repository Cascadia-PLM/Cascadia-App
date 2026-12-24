// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

/**
 * The recursive walk from a commit to its ancestors, in the two shapes this
 * codebase needs. They answer different questions, so they walk differently:
 *
 * - {@link commitAncestorSetCte} — which commits went into this one? Every
 *   commit reachable, through both parents. History is asked this way.
 * - {@link commitAncestorDepthCte} — what did this commit hold? The commit's
 *   own line, through `parent_id` alone. Version resolution is asked this way.
 *
 * ## Why resolution leaves the merge parent out
 *
 * Resolution takes, per item, the version recorded nearest the commit. A
 * second parent makes "nearest" mean something else than "latest on this
 * line", and `createMergeCommit` — the only writer of `merge_parent_id` —
 * names a change order's branch there. That parent did two kinds of harm:
 *
 * - It is a shortcut past main's own line. A branch cut early and released
 *   late parents on an old main, so everything main held then is suddenly a
 *   few steps from its head, nearer than the releases made in between. An item
 *   released meanwhile read as its superseded revision again.
 * - It reaches commits main never took. A branch records an edit when it is
 *   saved, and keeps that record when the change is discarded from the change
 *   order before its release. Main then read the discarded copy as its own.
 *
 * Nothing is lost by leaving it out: the merge commit itself records every
 * item the release published, deletions included, so main's line holds every
 * version main ever held.
 *
 * ## One statement of each
 *
 * Both were hand-written at six call sites and had drifted into disagreeing
 * about how to deduplicate: `CommitService` walked with `UNION` three times,
 * `VersionResolver` with `UNION ALL` three times. They are said once here so
 * the question stops being askable at a call site.
 *
 * ## Why `UNION ALL` was wrong
 *
 * A recursive term joined on `parent_id OR merge_parent_id` enumerates *paths*,
 * not nodes. ECO-as-Branch manufactures the topology that makes that expensive:
 * a branch is cut at main's head, its commits parent onto that chain, and
 * `createMergeCommit` writes `parent_id` = main's head together with
 * `merge_parent_id` = the ECO's head. Every release therefore closes a diamond,
 * and every diamond doubles the number of distinct root-to-head paths. Simulated
 * row counts for the walk after N releases on one design: N=10 → 3,070;
 * N=20 → 3.1M; N=25 → 100M; N=30 → 3.2B. This runs on the design item grid.
 *
 * The comment that stood over one of those sites reasoned "a diamond ancestor
 * is revisited at most once per extra path, and the DISTINCT ON collapse keeps
 * exactly one row per commit". Both halves are true. The arithmetic still fails,
 * because the number of paths is the thing that grows, and the collapse happens
 * after the walk has already produced its rows.
 *
 * `UNION` dedupes on the whole row. The set walk carries no depth, so that is
 * one row per commit. The depth walk follows a single parent, so each commit is
 * reached once, at one depth, and there is nothing to dedupe; it keeps `UNION`
 * so that no topology can make it enumerate paths again.
 */

/**
 * Ancestors as a **set** — one row per reachable commit, through both parents,
 * no ordering.
 *
 * For membership questions: is this commit an ancestor of that one, what is the
 * common ancestry of two heads. Carries no `depth`, so `UNION` collapses it to
 * exactly one row per commit.
 *
 * Emit after `WITH RECURSIVE`:
 * ``sql`WITH RECURSIVE ${commitAncestorSetCte(id)} SELECT id FROM commit_ancestors` ``
 */
export function commitAncestorSetCte(commitId: string): SQL {
  return sql`
    commit_ancestors AS (
      SELECT c.id, c.parent_id, c.merge_parent_id
      FROM commits c WHERE c.id = ${commitId}
      UNION
      SELECT c.id, c.parent_id, c.merge_parent_id
      FROM commits c
      INNER JOIN commit_ancestors ca
        ON c.id = ca.parent_id OR c.id = ca.merge_parent_id
    )`
}

/**
 * The commit's own line **ranked by distance** — `(id, depth, created_at)`,
 * for consumers that resolve "the most recent version at or before this
 * commit". Through `parent_id` only; the file comment says why.
 *
 * Pair with {@link ancestorsDedupedCte}, which is the `DISTINCT ON` collapse
 * every consumer applies to it.
 */
export function commitAncestorDepthCte(commitId: string): SQL {
  return sql`
    commit_ancestors AS (
      SELECT c.id, c.parent_id, c.created_at, 0 AS depth
      FROM commits c WHERE c.id = ${commitId}
      UNION
      SELECT c.id, c.parent_id, c.created_at, ca.depth + 1
      FROM commits c
      INNER JOIN commit_ancestors ca
        ON c.id = ca.parent_id
    )`
}

/**
 * One row per ancestor commit at its shallowest depth, named `ancestors`.
 *
 * Always follows {@link commitAncestorDepthCte}; kept beside it so the pair
 * cannot drift apart the way the six hand-written copies did.
 */
export const ancestorsDedupedCte: SQL = sql`
    ancestors AS (
      SELECT DISTINCT ON (id) id, depth, created_at
      FROM commit_ancestors
      ORDER BY id, depth
    )`
