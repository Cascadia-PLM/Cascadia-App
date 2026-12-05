// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { eq } from 'drizzle-orm'
import type { StepContentBlock } from '@cascadia/commons/items/types/work-instruction-content'
import { db } from '@/db'
import {
  workInstructionOperations,
  workInstructionPartAttachments,
  workInstructionSteps,
} from '@/db/schema/manufacturing'
import { takeFirst } from '@/db/take-first'

/** A whole procedure, as something that authored it elsewhere hands it over. */
export interface AuthoredInstructionContent {
  /** In the order the work is done. */
  operations: Array<{
    title: string
    steps: Array<{ title: string; blocks: Array<StepContentBlock> }>
  }>
  /** The parts the procedure handles besides the one it builds. */
  handledPartIds: Array<string>
}

/**
 * Writing a work instruction's content in one piece, for a client that
 * authored the whole procedure before the item existed — the design engine's
 * materialization, which reaches this through a registry it owns and the
 * composition root joins.
 */
export class WorkInstructionContentService {
  /**
   * Write operations, steps and part attachments onto an instruction that
   * has none. A no-op when it already has steps: a resumed run that created
   * the item and its content must not write the content twice, and one that
   * created only the item must still write it.
   */
  static async writeAuthored(
    workInstructionId: string,
    content: AuthoredInstructionContent,
    userId: string,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: workInstructionSteps.id })
        .from(workInstructionSteps)
        .where(eq(workInstructionSteps.workInstructionId, workInstructionId))
        .limit(1)
      if (existing) return

      let stepIndex = 0
      for (const [index, operation] of content.operations.entries()) {
        const row = takeFirst(
          await tx
            .insert(workInstructionOperations)
            .values({
              workInstructionId,
              orderIndex: index,
              title: operation.title.slice(0, 500),
            })
            .returning({ id: workInstructionOperations.id }),
        )
        for (const step of operation.steps) {
          await tx.insert(workInstructionSteps).values({
            workInstructionId,
            operationId: row.id,
            orderIndex: stepIndex++,
            title: step.title.slice(0, 500),
            content: { blocks: step.blocks },
          })
        }
      }

      // So a change to any of the handled parts raises a change alert on
      // the instruction.
      if (content.handledPartIds.length > 0) {
        await tx
          .insert(workInstructionPartAttachments)
          .values(
            content.handledPartIds.map((partId) => ({
              workInstructionId,
              partId,
              isOutput: false,
              createdBy: userId,
            })),
          )
          .onConflictDoNothing()
      }
    })
  }
}
