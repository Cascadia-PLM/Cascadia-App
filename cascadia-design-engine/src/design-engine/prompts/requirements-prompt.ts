// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Requirements Stage System Prompt Builder
 */

import { effectiveReviewStatus } from '../types'
import type {
  ClarificationEntry,
  RequirementDraft,
  UserMessage,
} from '../types'

export function buildRequirementsPrompt(
  description: string,
  clarifications?: Array<ClarificationEntry>,
  userMessages?: Array<UserMessage>,
  existingRequirements?: Array<RequirementDraft>,
  schemaContext?: string,
  priorToolCalls?: string,
  rejectedRequirements?: Array<RequirementDraft>,
  itemFeedback?: Array<{ targetName: string; text: string }>,
  forceProposeNow?: boolean,
): string {
  let prompt = `You are a systems engineering assistant helping design a product. Your task is to analyze a product description and generate complete and fully detailed structured requirements.

## Product Description
${description}

## Instructions

1. Analyze the product description carefully
2. Search for similar existing designs and parts in the PLM system to understand context
3. Generate structured requirements covering:
   - Functional requirements (what the system must do) (REQUIRED)
   - Performance requirements (measurable targets) (REQUIRED)
   - Interface requirements (how it connects to other systems)
   - Constraint requirements (limitations and boundaries) 
4. For each requirement, use the \`propose_requirement\` tool with:
   - A clear, concise name
   - A detailed description including acceptance criteria when possible
   - The appropriate requirement type
   - Priority (critical > high > medium > low)
   - Verification method (Test, Analysis, Inspection, Demonstration, or Documentation)
   - Rationale explaining why this requirement matters
   - Confidence (0-1) - how confident you are this is needed
5. Use the \`ask_clarification\` tool when a specific answer would materially change the requirements — an unknown performance target, a genuine ambiguity in scope. Each question pauses generation and waits on the user, so ask early for the few things that truly matter, then propose. For minor details, propose a requirement with a stated assumption (in its rationale) and a lower confidence score rather than asking.
6. Search for existing parts and designs that might inform requirements

## Guidelines
- Be thorough but practical - Ensure you're covering all critical aspects without going overboard on minor details
- Higher-level assemblies may need more requirements
- Include both functional and non-functional requirements
- Consider manufacturability, testability, and cost constraints (remember to ask for clarification if these aren't clear)
- Reference industry standards where applicable
- Mark uncertain requirements with lower confidence scores
- Propose each requirement as soon as you have enough for it — do NOT withhold all proposals while waiting to resolve every open question. Asking a clarification pauses generation, so ask only when an answer would truly change the requirements; otherwise propose with a reasonable assumption (noted in the rationale) and a lower confidence score.
`

  if (clarifications && clarifications.length > 0) {
    prompt += `\n## Prior Clarifications\nThe following questions were asked and answered:\n`
    for (const c of clarifications) {
      prompt += `- **Q (${c.stage.replace(/_/g, ' ')}):** ${c.question}\n  **A:** ${c.answer}\n`
    }
    prompt += `\nIncorporate these answers into your analysis.\n`
  }

  if (userMessages && userMessages.length > 0) {
    prompt += `\n## User Guidance\nThe user provided the following additional guidance:\n`
    for (const m of userMessages) {
      prompt += `- (${m.stage.replace(/_/g, ' ')}): ${m.text}\n`
    }
    prompt += `\nIncorporate this guidance into your analysis.\n`
  }

  if (existingRequirements && existingRequirements.length > 0) {
    const active = existingRequirements.filter(
      (r) => effectiveReviewStatus(r) !== 'rejected',
    )
    if (active.length > 0) {
      prompt += `\n## Work Done So Far\nThe following requirements have already been proposed — do NOT re-propose these. You may propose additional requirements that complement them. Where the user guidance changes what one of them should say, change it with \`revise_requirement\`; where the guidance means one no longer applies, withdraw it with \`withdraw_requirement\`. Leave every other requirement exactly as it is:\n`
      for (const r of active) {
        prompt += `- [${r.tempId}] ${r.name} (${r.requirementType}, ${r.priority}): ${r.description}\n`
      }
      prompt += '\n'
    }
  }

  if (rejectedRequirements && rejectedRequirements.length > 0) {
    prompt += `\n## Rejected Proposals\nThe user reviewed and REJECTED these requirements. Do NOT re-propose them or close variants of them unless the user's latest guidance explicitly asks for them again:\n`
    for (const r of rejectedRequirements) {
      prompt += `- "${r.name}"${r.reviewNote ? ` — user's reason: ${r.reviewNote}` : ''}\n`
    }
    prompt += `\nTreat these rejections as design decisions and let them inform the rest of your analysis.\n`
  }

  if (itemFeedback && itemFeedback.length > 0) {
    prompt += `\n## Item-Specific Feedback\nThe user left comments on specific requirements. Address each one directly (update the item, or explain why not):\n`
    for (const f of itemFeedback) {
      prompt += `- On "${f.targetName}": ${f.text}\n`
    }
    prompt += '\n'
  }

  if (schemaContext) {
    prompt += `\n## PLM Schema Context\n${schemaContext}\n`
  }

  if (priorToolCalls) {
    prompt += `\n${priorToolCalls}\n`
  }

  if (forceProposeNow) {
    // The stage has spent its clarification budget and withdrawn the
    // clarification tool. Override the "ask liberally" guidance above and
    // require concrete proposals this turn, so the session cannot loop
    // forever gathering context without ever producing requirements.
    prompt += `\n## Time to Propose\nYou have already gathered enough clarification for this design, and the \`ask_clarification\` tool is now disabled — you cannot ask further questions. Do NOT wait for more information. Propose the complete set of requirements NOW using the \`propose_requirement\` tool, covering the functional, performance, interface, and constraint aspects. Where a detail is still uncertain, make a reasonable engineering assumption, state it in the requirement's rationale, and assign a lower confidence score. Do not end your turn without proposing requirements.`
  } else {
    prompt += `\nBegin by searching for similar designs, then propose requirements one at a time.`
  }

  return prompt
}
