// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Turn one lab run into numbers and a readable report.
 *
 * Everything here is computed from the session's own artifacts and event log —
 * no model judges a run. The completeness checklist comes from the brief and
 * was written before the run.
 */

import type { LabBrief } from './briefs'

/** $ per million tokens (input, output). Cache discounts are not modelled, so this over-estimates. */
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-fable-5-2': [8, 40],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
}

interface Node {
  tempId: string
  name: string
  partType?: string
  isNew?: boolean
  quantity?: number
  material?: string
  children: Array<Node>
  interfaces?: Array<unknown>
  interfaceMappings?: Array<unknown>
  parametricSpec?: unknown
  cadGenerationHint?: string
  catalogComponentId?: string
  requiresManualSourcing?: boolean
  requirementTempIds?: Array<string>
  manufacturingConstraints?: unknown
  cadGeneration?: {
    status: string
    generationMethod?: string
    iterations?: number
    errorMessage?: string
    stepFileKey?: string
    boundingBox?: Record<string, number>
  }
  assemblyComposition?: {
    status: string
    errorMessage?: string
    assemblyStepFileKey?: string
    assemblyPlan?: string
    boundingBox?: Record<string, number>
  }
}

export interface SummaryInput {
  brief: LabBrief
  model: string
  sessionId: string
  session: any
  events: Array<Record<string, unknown>>
  timings: Record<string, number>
  usageRows: Array<{
    model: string | null
    inputTokens: number
    outputTokens: number
    durationMs: number
  }>
  simulatorUsage: { inputTokens: number; outputTokens: number; calls: number }
  stepFiles: Record<string, string>
  failure: string | null
}

function size(bb?: Record<string, number>): string {
  if (!bb) return '—'
  const f = (a: string, b: string) => ((bb[a] ?? 0) - (bb[b] ?? 0)).toFixed(1)
  return `${f('maxX', 'minX')} × ${f('maxY', 'minY')} × ${f('maxZ', 'minZ')}`
}

export function summarize(input: SummaryInput): {
  json: Record<string, unknown>
  markdown: string
} {
  const artifacts = input.session?.artifacts ?? {}
  const requirements: Array<any> = artifacts.requirements ?? []
  const bom = artifacts.bom
  const nodes: Array<{ node: Node; depth: number; parent?: Node }> = []
  const walk = (node: Node, depth: number, parent?: Node) => {
    nodes.push({ node, depth, parent })
    for (const child of node.children) walk(child, depth + 1, node)
  }
  if (bom) walk(bom.rootAssembly, 0)

  const leaves = nodes.filter((n) => n.node.children.length === 0)
  const assemblies = nodes.filter(
    (n) =>
      n.node.children.length > 0 &&
      !(
        n.node.partType === 'Manufacture' &&
        n.node.children.every(
          (c) => c.partType === 'Purchase' && c.children.length === 0,
        )
      ),
  )
  const manufacture = leaves.filter((n) => n.node.partType === 'Manufacture')
  const purchase = leaves.filter((n) => n.node.partType === 'Purchase')
  const names = nodes.map((n) => n.node.name.toLowerCase())

  const checklist = input.brief.expect.map((e) => ({
    label: e.label,
    found: names.some((name) =>
      e.anyOf.some((needle) => name.includes(needle)),
    ),
  }))

  // Everything the engine modelled or should have: made parts (a part cut
  // from stock has a child and is still one body) and purchased components
  // given reference geometry.
  const isFabricated = (node: Node) =>
    node.partType === 'Manufacture' &&
    node.children.length > 0 &&
    node.children.every(
      (c) => c.partType === 'Purchase' && c.children.length === 0,
    )
  const cadNodes = nodes.filter(
    (n) =>
      !!n.node.cadGeneration ||
      (n.node.partType === 'Manufacture' &&
        (n.node.children.length === 0 || isFabricated(n.node))),
  )
  const cad = cadNodes.map((n) => ({
    name: n.node.name,
    status: n.node.cadGeneration?.status ?? 'none',
    method: n.node.cadGeneration?.generationMethod ?? '—',
    iterations: n.node.cadGeneration?.iterations ?? 0,
    size: size(n.node.cadGeneration?.boundingBox),
    error: n.node.cadGeneration?.errorMessage,
    hasHint: !!n.node.cadGenerationHint,
    interfaces: n.node.interfaces?.length ?? 0,
  }))

  const asm = assemblies.map((n) => {
    let placements = 0
    try {
      placements =
        JSON.parse(n.node.assemblyComposition?.assemblyPlan ?? '{}').placements
          ?.length ?? 0
    } catch {
      /* unparseable plan counts as none */
    }
    return {
      name: n.node.name,
      children: n.node.children.length,
      childrenWithGeometry: n.node.children.filter(
        (c) =>
          c.cadGeneration?.stepFileKey ||
          c.assemblyComposition?.assemblyStepFileKey,
      ).length,
      placements,
      mappings: n.node.interfaceMappings?.length ?? 0,
      status: n.node.assemblyComposition?.status ?? 'none',
      hasStep: !!n.node.assemblyComposition?.assemblyStepFileKey,
      size: size(n.node.assemblyComposition?.boundingBox),
      error: n.node.assemblyComposition?.errorMessage,
    }
  })

  const usage = { inputTokens: 0, outputTokens: 0, cost: 0 }
  for (const row of input.usageRows) {
    usage.inputTokens += row.inputTokens
    usage.outputTokens += row.outputTokens
    const [pin, pout] = PRICES[row.model ?? ''] ?? [0, 0]
    usage.cost += (row.inputTokens * pin + row.outputTokens * pout) / 1e6
  }
  const simCost =
    (input.simulatorUsage.inputTokens * 4 +
      input.simulatorUsage.outputTokens * 20) /
    1e6

  const errors = input.events
    .filter((e) => e.type === 'error')
    .map((e) => `${e.stage}: ${e.message}`)
  const clarifications = input.events.filter(
    (e) => e.type === 'clarification_answered',
  ).length
  const validationIssues: Array<{ severity: string; message: string }> =
    bom?.validationIssues ?? []

  const json = {
    brief: input.brief.id,
    model: input.model,
    sessionId: input.sessionId,
    finalStage: input.session?.stage,
    status: input.session?.status,
    failure: input.failure,
    errors,
    clarifications,
    timingsSec: Object.fromEntries(
      Object.entries(input.timings).map(([k, v]) => [k, Math.round(v / 1000)]),
    ),
    usage: {
      ...usage,
      cost: Number(usage.cost.toFixed(2)),
      simulatorCost: Number(simCost.toFixed(2)),
    },
    requirements: requirements.length,
    bom: {
      nodes: nodes.length,
      assemblies: assemblies.length,
      manufacture: manufacture.length,
      purchase: purchase.length,
      purchaseFromCatalog: purchase.filter((n) => n.node.catalogComponentId)
        .length,
      purchaseManualSourcing: purchase.filter(
        (n) => n.node.requiresManualSourcing,
      ).length,
      totalQuantity: leaves.reduce((sum, n) => sum + (n.node.quantity ?? 1), 0),
      maxDepth: Math.max(0, ...nodes.map((n) => n.depth)),
      uncoveredRequirements: bom?.uncoveredRequirements?.length ?? null,
      validationErrors: validationIssues.filter((i) => i.severity === 'error')
        .length,
      validationWarnings: validationIssues.filter(
        (i) => i.severity === 'warning',
      ).length,
      checklistFound: checklist.filter((c) => c.found).length,
      checklistTotal: checklist.length,
      checklistMissing: checklist.filter((c) => !c.found).map((c) => c.label),
    },
    cad: {
      parts: cad.length,
      complete: cad.filter((c) => c.status === 'complete').length,
      failed: cad.filter((c) => c.status === 'failed').length,
      parametric: cad.filter((c) => c.method === 'parametric').length,
      meanIterations:
        cad
          .filter((c) => c.iterations > 0)
          .reduce((s, c) => s + c.iterations, 0) /
        Math.max(1, cad.filter((c) => c.iterations > 0).length),
      detail: cad,
    },
    assembly: {
      nodes: asm.length,
      withStep: asm.filter((a) => a.hasStep).length,
      detail: asm,
    },
    stepFiles: Object.values(input.stepFiles),
  }

  const tree = nodes
    .map(({ node, depth }) => {
      const tags = [
        node.partType ?? '?',
        node.quantity && node.quantity !== 1 ? `×${node.quantity}` : '',
        node.catalogComponentId ? 'catalog' : '',
        node.requiresManualSourcing ? 'manual-sourcing' : '',
        node.parametricSpec ? 'parametric' : '',
        node.interfaces?.length ? `${node.interfaces.length} if` : '',
        node.interfaceMappings?.length
          ? `${node.interfaceMappings.length} map`
          : '',
        node.cadGeneration ? `cad:${node.cadGeneration.status}` : '',
        node.assemblyComposition
          ? `asm:${node.assemblyComposition.status}`
          : '',
      ].filter(Boolean)
      return `${'  '.repeat(depth)}- ${node.name} [${tags.join(', ')}]`
    })
    .join('\n')

  const md = [
    `# Lab run — ${input.brief.id} on ${input.model}`,
    '',
    `Session \`${input.sessionId}\` · final stage **${json.finalStage}** · status ${json.status}${input.failure ? ' · **RUN FAILED**' : ''}`,
    '',
    `| | |`,
    `|---|---|`,
    `| Time (s) | ${Object.entries(json.timingsSec)
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')} |`,
    `| Tokens | ${usage.inputTokens.toLocaleString('en-US')} in / ${usage.outputTokens.toLocaleString('en-US')} out ≈ $${json.usage.cost} (+ $${json.usage.simulatorCost} simulated user) |`,
    `| Clarifications answered | ${clarifications} |`,
    `| Requirements | ${requirements.length} |`,
    `| BOM | ${json.bom.nodes} nodes · ${json.bom.assemblies} assemblies · ${json.bom.manufacture} manufacture · ${json.bom.purchase} purchase (${json.bom.purchaseFromCatalog} from catalog, ${json.bom.purchaseManualSourcing} manual sourcing) · depth ${json.bom.maxDepth} |`,
    `| BOM checklist | ${json.bom.checklistFound}/${json.bom.checklistTotal}${json.bom.checklistMissing.length ? ` — missing: ${json.bom.checklistMissing.join('; ')}` : ''} |`,
    `| BOM validation | ${json.bom.validationErrors} errors · ${json.bom.validationWarnings} warnings · ${json.bom.uncoveredRequirements ?? '?'} uncovered requirements |`,
    `| CAD | ${json.cad.complete}/${json.cad.parts} complete · ${json.cad.failed} failed · ${json.cad.parametric} parametric · mean ${json.cad.meanIterations.toFixed(1)} attempts |`,
    `| Assemblies | ${json.assembly.withStep}/${json.assembly.nodes} rendered to STEP |`,
    '',
    errors.length
      ? `## Errors\n${errors.map((e) => `- ${e}`).join('\n')}\n`
      : '',
    input.failure ? `## Failure\n\`\`\`\n${input.failure}\n\`\`\`\n` : '',
    '## BOM tree',
    '```',
    tree || '(no BOM)',
    '```',
    '',
    '## CAD parts',
    '| Part | Status | Method | Attempts | Size (mm) | Hint | Interfaces | Error |',
    '|---|---|---|---|---|---|---|---|',
    ...cad.map(
      (c) =>
        `| ${c.name} | ${c.status} | ${c.method} | ${c.iterations || '—'} | ${c.size} | ${c.hasHint ? 'yes' : 'no'} | ${c.interfaces} | ${c.error ?? ''} |`,
    ),
    '',
    '## Assemblies',
    '| Assembly | Children | With geometry | Placements | Mappings | Status | Size (mm) | Note |',
    '|---|---|---|---|---|---|---|---|',
    ...asm.map(
      (a) =>
        `| ${a.name} | ${a.children} | ${a.childrenWithGeometry} | ${a.placements} | ${a.mappings} | ${a.status} | ${a.size} | ${a.error ?? ''} |`,
    ),
    '',
    validationIssues.length
      ? `## BOM validation issues\n${validationIssues.map((i) => `- [${i.severity}] ${i.message}`).join('\n')}\n`
      : '',
  ]
    .filter((line) => line !== '')
    .join('\n')

  return { json, markdown: md + '\n' }
}
