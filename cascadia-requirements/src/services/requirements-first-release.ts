// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this module keeps of an item's row id, when that item is released for
 * the first time: a requirement's parent, and the test a run is recorded
 * against (`services/first-release.ts`).
 */

import type { DraftFollower } from '@/services/first-release'
import { requirements, testExecutions } from '@/db/schema/requirements'
import { namesDraft, successorOf } from '@/services/first-release'

export const followRequirementDrafts: DraftFollower = async (tx, release) => {
  const { parentRequirementId } = requirements
  await tx
    .update(requirements)
    .set({ parentRequirementId: successorOf(parentRequirementId, release) })
    .where(namesDraft(parentRequirementId, release))

  await tx
    .update(testExecutions)
    .set({ testCaseId: successorOf(testExecutions.testCaseId, release) })
    .where(namesDraft(testExecutions.testCaseId, release))
}
