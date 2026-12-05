// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where a drafted procedure's content goes once its item exists.
 *
 * A work instruction's item is created through `ItemService`, like any other
 * item. Its operations, steps and the parts it handles live in tables of the
 * module that owns the type, and this package does not import that one: it
 * declares what it needs written, and the composition root
 * (`cascadia-app/src/modules.server.ts`) hands it the writer. Without one
 * the deployment has nowhere to put a procedure, and materialization creates
 * no work instructions — the same answer as the type being switched off.
 */

import type { StepContentBlock } from '@cascadia/commons/items/types/work-instruction-content'

export interface DraftedInstructionContent {
  /** In the order the work is done. */
  operations: Array<{
    title: string
    steps: Array<{ title: string; blocks: Array<StepContentBlock> }>
  }>
  /** The parts the procedure handles besides the one it builds. */
  handledPartIds: Array<string>
}

/**
 * Write the content onto the instruction. Must be a no-op when the
 * instruction already has steps: a resumed run that created the item and its
 * content must not write the content twice, and one that created only the
 * item must still write it.
 */
export type InstructionContentWriter = (
  workInstructionId: string,
  content: DraftedInstructionContent,
  userId: string,
) => Promise<void>

let writer: InstructionContentWriter | undefined

/** Supply the writer. Called from a composition root. */
export function registerInstructionContentWriter(
  provider: InstructionContentWriter,
): void {
  writer = provider
}

/** The registered writer, when the deployment can hold work instructions. */
export function instructionContentWriter():
  InstructionContentWriter | undefined {
  return writer
}
