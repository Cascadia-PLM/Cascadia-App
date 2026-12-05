// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Requirements Stage Tools
 *
 * Tools available to the LLM during the requirements generation stage.
 * Reuses existing PLM search handlers and adds stage-specific tools.
 */

import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import { decodeEntities, toolErrorMessage } from './tool-utils'
import type { ToolContext } from '@/ai/tools/permission-wrapper'
import type { RequirementDraft } from '../types'
import { searchDesignsHandler, searchItemsHandler } from '@/ai/tools/handlers'

/** Create tool definitions for the requirements stage */
export function createRequirementsTools(
  context: ToolContext,
  // Returns the resulting tempId and whether a new requirement was added; the
  // stage owns dedup (a re-proposed name returns the existing tempId, and a
  // match against a user-rejected requirement is flagged back to the LLM).
  onPropose: (requirement: RequirementDraft) => {
    tempId: string
    added: boolean
    rejectedByUser?: boolean
    message?: string
  },
  onClarification: (
    questionId: string,
    question: string,
    options?: Array<string>,
    multiSelect?: boolean,
  ) => void,
  // Once the stage has spent its clarification budget it withholds this tool so
  // the model can no longer stall by asking more questions — it must propose.
  options?: {
    allowClarification?: boolean
    /**
     * Change or withdraw a requirement that already exists. Given when the
     * stage is revising a set of requirements rather than drafting one — a
     * variant, an approved correction, a comment on a requirement. Each
     * returns a refusal message, or null when the change was made.
     */
    onRevise?: (
      tempId: string,
      patch: Partial<
        Pick<
          RequirementDraft,
          | 'name'
          | 'description'
          | 'priority'
          | 'verificationMethod'
          | 'rationale'
        >
      >,
    ) => string | null
    onWithdraw?: (tempId: string, reason: string) => string | null
  },
) {
  const searchExistingDesigns = toolDefinition({
    name: 'search_existing_designs',
    description:
      'Search for existing designs in the PLM system that may be similar to what is being designed.',
    inputSchema: z.object({
      query: z.string().describe('Search query for design names or codes'),
      limit: z.number().optional().describe('Max results (default 10)'),
    }),
    outputSchema: z.object({
      designs: z.array(z.record(z.string(), z.unknown())),
      total: z.number(),
      error: z.string().optional(),
    }),
  }).server(async (input) => {
    try {
      const result = await searchDesignsHandler(
        { query: input.query, limit: input.limit ?? 10 },
        context,
      )
      return result
    } catch (err) {
      return { designs: [], total: 0, error: toolErrorMessage(err) }
    }
  })

  const searchPartsLibrary = toolDefinition({
    name: 'search_parts_library',
    description:
      'Search for existing parts in the PLM standard library that might be reused.',
    inputSchema: z.object({
      query: z.string().describe('Search query for part names or numbers'),
      itemType: z
        .enum(['Part', 'Document', 'Requirement'])
        .optional()
        .describe('Filter by item type'),
      limit: z.number().optional().describe('Max results (default 10)'),
    }),
    outputSchema: z.object({
      items: z.array(z.record(z.string(), z.unknown())),
      total: z.number(),
      error: z.string().optional(),
    }),
  }).server(async (input) => {
    try {
      const result = await searchItemsHandler(
        {
          query: input.query,
          itemType: input.itemType,
          limit: input.limit ?? 10,
        },
        context,
      )
      return result
    } catch (err) {
      return { items: [], total: 0, error: toolErrorMessage(err) }
    }
  })

  const proposeRequirement = toolDefinition({
    name: 'propose_requirement',
    description:
      'Propose a new requirement for the design. Each requirement should be specific, measurable where possible, and traceable.',
    inputSchema: z.object({
      name: z.string().describe('Short requirement name'),
      description: z
        .string()
        .describe('Detailed description with acceptance criteria'),
      requirementType: z
        .enum(['Functional', 'Performance', 'Interface', 'Constraint', 'Other'])
        .describe('Category of requirement'),
      priority: z
        .enum(['low', 'medium', 'high', 'critical'])
        .describe('Priority level'),
      verificationMethod: z
        .enum([
          'Analysis',
          'Inspection',
          'Test',
          'Demonstration',
          'Documentation',
        ])
        .describe('How this requirement will be verified'),
      rationale: z.string().describe('Why this requirement is needed'),
      confidence: z
        .number()
        .min(0)
        .max(1)
        .describe('Confidence level 0-1 that this requirement is needed'),
    }),
    outputSchema: z.object({
      tempId: z.string(),
      added: z.boolean(),
      rejectedByUser: z.boolean().optional(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    // Models sometimes HTML-escape plain text ("Payload &amp; Cargo"); decode
    // before storing so the text is clean wherever it is shown or materialized.
    const requirement: RequirementDraft = {
      tempId: crypto.randomUUID(),
      name: decodeEntities(input.name),
      description: decodeEntities(input.description),
      requirementType: input.requirementType,
      priority: input.priority,
      verificationMethod: input.verificationMethod,
      rationale: decodeEntities(input.rationale),
      confidence: input.confidence,
      source: 'ai',
      reviewStatus: 'proposed',
    }
    // Stage-owned dedup: a re-proposed name returns the existing tempId.
    return onPropose(requirement)
  })

  const askClarification = toolDefinition({
    name: 'ask_clarification',
    description:
      'Ask the user a clarification question about the design when more information is needed to generate accurate requirements. ALWAYS provide `options` when the answer is a known choice from a finite set. Set `multiSelect: true` when more than one option can apply ("select all that apply").',
    inputSchema: z.object({
      question: z
        .string()
        .describe(
          'The question to ask the user. Keep it concise — options are rendered separately, so do not embed an inline list of choices in the question text.',
        ),
      options: z
        .array(z.string())
        .optional()
        .describe(
          'Suggested answers, presented as buttons or checkboxes. Provide these whenever the answer is a known choice from a finite set.',
        ),
      multiSelect: z
        .boolean()
        .optional()
        .describe(
          'True when the user can pick more than one option ("select all that apply"). Defaults to false (single choice).',
        ),
    }),
    outputSchema: z.object({
      acknowledged: z.boolean(),
    }),
  }).server((input) => {
    const questionId = crypto.randomUUID()
    onClarification(
      questionId,
      input.question,
      input.options,
      input.multiSelect,
    )
    return { acknowledged: true }
  })

  const reviseRequirement = toolDefinition({
    name: 'revise_requirement',
    description:
      'Change a requirement that already exists, in place — a different target value, wording or priority. Use it when the user guidance, an approved correction or a comment means an existing requirement still applies but with different content. Give only the fields that change.',
    inputSchema: z.object({
      tempId: z.string().describe('tempId of the requirement to change'),
      name: z.string().optional().describe('New short name'),
      description: z
        .string()
        .optional()
        .describe('New description with acceptance criteria'),
      priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
      verificationMethod: z
        .enum([
          'Analysis',
          'Inspection',
          'Test',
          'Demonstration',
          'Documentation',
        ])
        .optional(),
      rationale: z.string().describe('Why the requirement changes'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    const refusal = options?.onRevise?.(input.tempId, {
      ...(input.name !== undefined ? { name: decodeEntities(input.name) } : {}),
      ...(input.description !== undefined
        ? { description: decodeEntities(input.description) }
        : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.verificationMethod !== undefined
        ? { verificationMethod: input.verificationMethod }
        : {}),
      rationale: decodeEntities(input.rationale),
    })
    return refusal ? { success: false, message: refusal } : { success: true }
  })

  const withdrawRequirement = toolDefinition({
    name: 'withdraw_requirement',
    description:
      'Withdraw a requirement that no longer applies to this design (for example, a fuel-tank requirement when the design becomes electric). The requirement is kept on record as withdrawn and no longer drives the BOM. Use it only when the user guidance or an approved correction removes the need.',
    inputSchema: z.object({
      tempId: z.string().describe('tempId of the requirement to withdraw'),
      reason: z.string().describe('Why it no longer applies'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    const refusal = options?.onWithdraw?.(
      input.tempId,
      decodeEntities(input.reason),
    )
    return refusal ? { success: false, message: refusal } : { success: true }
  })

  const allowClarification = options?.allowClarification ?? true

  return [
    searchExistingDesigns,
    searchPartsLibrary,
    proposeRequirement,
    ...(options?.onRevise ? [reviseRequirement] : []),
    ...(options?.onWithdraw ? [withdrawRequirement] : []),
    ...(allowClarification ? [askClarification] : []),
  ]
}
