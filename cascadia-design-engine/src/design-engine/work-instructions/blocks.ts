// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Turns a session's drafted instruction into what a WorkInstruction item
 * stores: operations, and steps made of content blocks.
 *
 * The draft speaks in BOM tempIds, because it is written before the design
 * has items. This is where those become item ids — which is why it runs at
 * materialization and nowhere else.
 *
 * Pure: no database. The caller supplies the id mapping and the ids.
 */

import type {
  WorkInstructionDraft,
  WorkInstructionDraftStep,
} from '../multidomain-types'
import type {
  AssemblyStepPart,
  StepContentBlock,
} from '@cascadia/commons/items/types/work-instruction-content'

export interface BuiltOperation {
  title: string
  steps: Array<{ title: string; blocks: Array<StepContentBlock> }>
}

const quantity = (n: number) =>
  Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)

/** The step's words: the instruction, then what it uses and needs. */
export function stepText(step: WorkInstructionDraftStep): string {
  const lines = [step.text]
  if (step.consumes.length > 0) {
    lines.push(
      `Uses: ${step.consumes.map((c) => `${quantity(c.quantity)} × ${c.name}`).join('; ')}.`,
    )
  }
  if (step.tools.length > 0) lines.push(`Tools: ${step.tools.join(', ')}.`)
  if (step.caution) lines.push(`Caution: ${step.caution}`)
  return lines.join('\n\n')
}

/**
 * The 3D view of a step: everything the earlier steps installed, in place,
 * and what this step adds, with the way it goes in.
 *
 * An instance whose BOM node has no item is left out: there is nothing to
 * draw for it. Returns null when nothing would be shown.
 */
export function assemblyParts(
  draft: Pick<WorkInstructionDraft, 'instances' | 'steps'>,
  stepIndex: number,
  itemIdOf: (tempId: string) => string | undefined,
): Array<AssemblyStepPart> | null {
  const byKey = new Map(draft.instances.map((i) => [i.key, i]))
  const parts: Array<AssemblyStepPart> = []
  draft.steps.slice(0, stepIndex + 1).forEach((step, index) => {
    for (const add of step.adds) {
      const instance = byKey.get(add.instanceKey)
      const partId = instance ? itemIdOf(instance.tempId) : undefined
      if (!instance || !partId) continue
      const adding = index === stepIndex
      parts.push({
        key: instance.key,
        partId,
        name: instance.name,
        transform: instance.transform,
        role: adding ? 'adding' : 'installed',
        ...(adding && add.distanceMm > 0
          ? { approach: add.approach, distance: add.distanceMm }
          : {}),
      })
    }
  })
  return parts.length > 0 ? parts : null
}

export function stepBlocks(
  draft: Pick<WorkInstructionDraft, 'kind' | 'instances' | 'steps'>,
  stepIndex: number,
  itemIdOf: (tempId: string) => string | undefined,
  newId: () => string,
): Array<StepContentBlock> {
  const step = draft.steps[stepIndex]
  if (!step) return []
  const blocks: Array<StepContentBlock> = [
    { id: newId(), type: 'text', content: stepText(step) },
  ]
  if (draft.kind === 'assembly') {
    const parts = assemblyParts(draft, stepIndex, itemIdOf)
    if (parts) {
      const adding = parts.filter((p) => p.role === 'adding')
      blocks.push({
        id: newId(),
        type: 'assembly',
        caption:
          adding.length > 0
            ? `Adding: ${[...new Set(adding.map((p) => p.name))].join(', ')}`
            : 'The assembly at this step',
        assembly: { parts },
      })
    }
  }
  for (const check of step.checks) {
    blocks.push({
      id: newId(),
      type: 'dataField',
      fieldType: check.kind,
      fieldLabel: check.label,
      fieldRequired: check.required ?? true,
      ...(check.kind === 'numeric' &&
      (check.min !== undefined || check.max !== undefined)
        ? { fieldValidation: { min: check.min, max: check.max } }
        : {}),
    })
  }
  return blocks
}

/** The draft's steps grouped into operations, in the order they are done. */
export function buildOperations(
  draft: Pick<WorkInstructionDraft, 'kind' | 'instances' | 'steps'>,
  itemIdOf: (tempId: string) => string | undefined,
  newId: () => string,
): Array<BuiltOperation> {
  const operations: Array<BuiltOperation> = []
  draft.steps.forEach((step, index) => {
    // Consecutive steps of one operation share it; an operation the
    // procedure returns to later is a new phase of the work.
    let operation = operations.at(-1)
    if (!operation || operation.title !== step.operation) {
      operation = { title: step.operation, steps: [] }
      operations.push(operation)
    }
    operation.steps.push({
      title: step.title,
      blocks: stepBlocks(draft, index, itemIdOf, newId),
    })
  })
  return operations
}

/** The BOM nodes an instruction involves, besides the one it builds. */
export function involvedTempIds(
  draft: Pick<WorkInstructionDraft, 'outputTempId' | 'instances' | 'steps'>,
): Array<string> {
  const ids = new Set<string>()
  for (const instance of draft.instances) ids.add(instance.tempId)
  for (const step of draft.steps) {
    for (const used of step.consumes) ids.add(used.tempId)
  }
  ids.delete(draft.outputTempId)
  return [...ids]
}
