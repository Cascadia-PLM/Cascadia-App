// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a design-scoped read shares across route modules: the checks that a
 * branch, tag or commit a request names belongs to the design in its path,
 * and the version-context query and link shapes of the traceability reads.
 *
 * Apart from `designs.ts` so a module that mounts routes under a design can
 * use them without importing the designs router — which reads its mount point
 * as it is built, before the module importing it has registered anything.
 */

import { z } from 'zod'
import { BranchService } from '@/services/BranchService'
import { CommitService } from '@/services/CommitService'
import { DesignService } from '@/services/DesignService'
import { NotFoundError } from '@/errors'

/**
 * Whether a value could be an id at all. The three checks below answer one
 * that could not, such as the name `main`, as one that does not exist: the
 * database takes no other spelling of an id, and refusing it here says so.
 */
function isId(value: string): boolean {
  return z.guid().safeParse(value).success
}

/**
 * Assert a branch a request names is one of the design in its path.
 *
 * A branch belongs to one design, and a request naming one reads that
 * design's contents on it or writes onto it. Another design's branch would
 * carry the request past the design the path was checked against, so it is
 * answered as one that does not exist, and the refusal does not say which
 * branch ids are real.
 */
export async function requireBranchOfDesign(
  designId: string,
  branchId: string,
) {
  const branch = isId(branchId) ? await BranchService.getById(branchId) : null
  if (branch?.designId !== designId) {
    throw new NotFoundError('Branch', branchId)
  }
  return branch
}

/**
 * `requireBranchOfDesign` for a tag. A tag names a commit of its own design,
 * so resolving at another design's tag reads that design's contents.
 */
export async function requireTagOfDesign(designId: string, tagId: string) {
  const tag = isId(tagId) ? await DesignService.getTag(tagId) : null
  if (tag?.designId !== designId) {
    throw new NotFoundError('Tag', tagId)
  }
}

/**
 * `requireBranchOfDesign` for a commit. Resolving at a commit reads the
 * contents of whichever design it belongs to, as of that commit.
 */
export async function requireCommitOfDesign(
  designId: string,
  commitId: string,
) {
  const commit = isId(commitId) ? await CommitService.getById(commitId) : null
  if (commit?.designId !== designId) {
    throw new NotFoundError('Commit', commitId)
  }
}

/** The version context a traceability read is asked at: main when none is named. */
export const rtmQuerySchema = z.object({
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})
export const rtmLinkSchema = z.object({
  relationshipId: z.string().uuid(),
  itemId: z.string().uuid(),
  masterId: z.string().uuid(),
  itemNumber: z.string(),
  name: z.string().nullable(),
  itemType: z.string(),
  revision: z.string(),
  state: z.string(),
  suspect: z.boolean(),
  suspectReasons: z.array(z.enum(['source_revised', 'target_revised'])),
})
