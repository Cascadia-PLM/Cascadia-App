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

/**
 * Cache-read price as a fraction of the input price, per model; a 5-minute
 * cache write is 1.25x input on all of them.
 */
const CACHE_READ: Record<string, number> = {
  'claude-opus-5-5': 0.05,
  'claude-fable-5-2': 0.025,
  'claude-sonnet-5-5': 0.05,
}
const CACHE_WRITE = 1.25

/** What a stage's tokens cost, with cache reads and writes at their own rates. */
export function billedCost(model: string, u: Record<string, number>): number {
  const [pin, pout] = PRICES[model] ?? [0, 0]
  const read = u.cacheReadTokens ?? 0
  const write = u.cacheWriteTokens ?? 0
  const uncached = (u.inputTokens ?? 0) - read - write
  return (
    (uncached * pin +
      read * pin * (CACHE_READ[model] ?? 0.1) +
      write * pin * CACHE_WRITE +
      (u.outputTokens ?? 0) * pout) /
    1e6
  )
}

/** $ per million tokens (input, output). The list estimate ignores cache discounts; `billedCost` does not. */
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

/** One `design_session_files` row, as the report needs it. */
export interface StagedFileSummary {
  kind: string
  nodeTempId: string | null
  fileName: string
  /** Materialization turned it into a vault file on an item. */
  attached: boolean
}

export interface SummaryInput {
  brief: LabBrief
  model: string
  sessionId: string
  session: any
  events: Array<Record<string, unknown>>
  timings: Record<string, number>
  /** Tokens by stage, with the cache split: see `readProcessLlmUsage`. */
  usageByStage?: Record<string, Record<string, number>>
  usageRows: Array<{
    model: string | null
    inputTokens: number
    outputTokens: number
    durationMs: number
  }>
  simulatorUsage: { inputTokens: number; outputTokens: number; calls: number }
  stepFiles: Record<string, string>
  stagedFiles?: Array<StagedFileSummary>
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
  // A board the Electronics stage designed is one body; what is soldered to
  // it is not modelled separately.
  const onEcadBoard = (n: { parent?: Node }) =>
    (n.parent?.cadGeneration as { generationMethod?: string } | undefined)
      ?.generationMethod === 'ecad'
  const cadNodes = nodes.filter(
    (n) =>
      !onEcadBoard(n) &&
      (!!n.node.cadGeneration ||
        (n.node.partType === 'Manufacture' &&
          (n.node.children.length === 0 || isFabricated(n.node)))),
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

  // Materialization is the session's last stage and its only write into
  // PLM; until it has run, the generated files exist only as staged rows.
  const stagedFiles = input.stagedFiles ?? []
  const result = input.session?.artifacts?.materializationResult as
    | {
        mode?: string
        designId: string
        designName?: string | null
        ecoNumber?: string
        createdItems: Array<{ itemType: string }>
        bomRelationshipsCreated: number
        attachedFiles?: number
        workInstructions?: {
          created: number
          failed: Array<{ name: string; reason: string }>
        }
      }
    | undefined
  const materialization = {
    materialized: !!result,
    mode: result?.mode ?? null,
    designId: result?.designId ?? null,
    designName: result?.designName ?? null,
    ecoNumber: result?.ecoNumber ?? null,
    items: result?.createdItems.length ?? 0,
    parts:
      result?.createdItems.filter((i) => i.itemType === 'Part').length ?? 0,
    bomRelationships: result?.bomRelationshipsCreated ?? 0,
    attachedFiles: result?.attachedFiles ?? 0,
    stagedFiles: stagedFiles.length,
    stagedFilesAttached: stagedFiles.filter((f) => f.attached).length,
  }

  const boards: Array<any> = artifacts.electronics?.boards ?? []
  const units: Array<any> = artifacts.firmware?.units ?? []
  const instructions: Array<any> =
    artifacts.workInstructions?.instructions ?? []
  const instructionSteps = instructions.flatMap((d) => d.steps ?? [])
  const pathOf = (status: string) =>
    instructionSteps.filter((s) => s.pathCheck?.status === status).length
  const checks: Array<any> = artifacts.simulation?.checks ?? []
  const rounds: Array<any> = artifacts.iteration?.iterations ?? []
  const verdicts = { verified: 0, failed: 0, not_run: 0, not_covered: 0 }
  for (const entry of Object.values(
    (artifacts.simulation?.verification ?? {}) as Record<string, any>,
  )) {
    const verdict = entry.verdict as keyof typeof verdicts
    if (verdict in verdicts) verdicts[verdict]++
  }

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
    usageByStage: Object.fromEntries(
      Object.entries(input.usageByStage ?? {}).map(
        ([stage, u]): [string, Record<string, number>] => [
          stage,
          {
            ...u,
            billedCost: Number(billedCost(input.model, u).toFixed(2)),
          },
        ],
      ),
    ),
    usage: {
      ...usage,
      billedCost: Number(
        Object.values(input.usageByStage ?? {})
          .reduce((sum, u) => sum + billedCost(input.model, u), 0)
          .toFixed(2),
      ),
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
    electronics: {
      boards: boards.length,
      designed: boards.filter((b) => b.status === 'board_ok').length,
      detail: boards.map((b) => ({
        name: b.name,
        status: b.status,
        attempts: b.iterations ?? null,
        components: b.circuit?.components?.length ?? 0,
        nets: b.circuit?.nets?.length ?? 0,
        ercErrors: b.erc?.errors?.length ?? null,
        drcErrors: b.drc?.errors?.length ?? null,
        unconnected: b.drc?.unconnectedCount ?? null,
        routed: b.routing
          ? `${b.routing.routedNets}/${b.routing.totalNets}`
          : null,
        sizeMm: b.board ? `${b.board.widthMm} × ${b.board.heightMm}` : null,
        pins: b.pinMap?.length ?? 0,
        issues: b.issues ?? [],
      })),
    },
    workInstructions: {
      instructions: instructions.length,
      ready: instructions.filter((d) => d.status === 'drafted').length,
      steps: instructionSteps.length,
      pathsClear: pathOf('clear'),
      pathsBlocked: pathOf('collides'),
      pathsUnchecked: pathOf('unchecked'),
      created: result?.workInstructions?.created ?? 0,
      notCreated: result?.workInstructions?.failed ?? [],
      detail: instructions.map((d) => ({
        name: d.name,
        kind: d.kind,
        status: d.status,
        passes: d.attempts ?? null,
        steps: d.steps?.length ?? 0,
        instances: d.instances?.length ?? 0,
        minutes: d.estimatedTimeMin ?? null,
        checks: (d.steps ?? []).reduce(
          (n: number, s: any) => n + (s.checks?.length ?? 0),
          0,
        ),
        blocked: (d.steps ?? []).filter(
          (s: any) => s.pathCheck?.status === 'collides',
        ).length,
        issues: d.issues ?? [],
      })),
    },
    firmware: {
      units: units.length,
      built: units.filter((u) => u.status === 'built').length,
      detail: units.map((u) => ({
        name: u.name,
        status: u.status,
        board: u.platformBoard,
        attempts: u.iterations ?? null,
        files: u.files?.length ?? 0,
        lines: (u.files ?? []).reduce(
          (sum: number, f: any) => sum + String(f.content).split('\n').length,
          0,
        ),
        testsPassed: u.unitTests?.passed ?? null,
        testsFailed: u.unitTests?.failed ?? null,
        flashPercent: u.build?.flashPercent ?? null,
        ramPercent: u.build?.ramPercent ?? null,
        issues: u.issues ?? [],
      })),
    },
    simulation: {
      checks: checks.length,
      selected: checks.filter((c) => c.selected).length,
      passed: checks.filter((c) => c.status === 'passed').length,
      failed: checks.filter((c) => c.status === 'failed').length,
      couldNotRun: checks.filter((c) => c.status === 'error').length,
      requirements: verdicts,
      correctionRounds: rounds.length,
      correctionState: artifacts.iteration?.state ?? null,
      changes: rounds.flatMap((r) =>
        (r.changes ?? []).map((c: any) => ({
          round: r.index,
          kind: c.kind,
          target: c.targetName,
          status: c.status,
          instruction: c.instruction,
          note: c.resultNote ?? null,
        })),
      ),
      openFindings: artifacts.iteration?.openFindings ?? [],
      detail: checks.map((c) => ({
        discipline: c.discipline,
        kind: c.kind,
        title: c.title,
        status: c.status,
        summary: c.summary ?? c.detail ?? null,
        requirements: c.requirementTempIds?.length ?? 0,
        iteration: c.iteration ?? null,
      })),
    },
    materialization,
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
    `| Tokens | ${usage.inputTokens.toLocaleString('en-US')} in / ${usage.outputTokens.toLocaleString('en-US')} out ≈ $${json.usage.cost} at list, $${json.usage.billedCost} with cache rates (+ $${json.usage.simulatorCost} simulated user) |`,
    `| Tokens by stage | ${Object.entries(json.usageByStage)
      .map(
        ([stage, u]) =>
          `${stage}: ${u.calls ?? 0} calls, ${(u.inputTokens ?? 0).toLocaleString('en-US')} in (${(u.cacheReadTokens ?? 0).toLocaleString('en-US')} cached), ${(u.outputTokens ?? 0).toLocaleString('en-US')} out, $${u.billedCost}`,
      )
      .join(' · ')} |`,
    `| Clarifications answered | ${clarifications} |`,
    `| Requirements | ${requirements.length} |`,
    `| BOM | ${json.bom.nodes} nodes · ${json.bom.assemblies} assemblies · ${json.bom.manufacture} manufacture · ${json.bom.purchase} purchase (${json.bom.purchaseFromCatalog} from catalog, ${json.bom.purchaseManualSourcing} manual sourcing) · depth ${json.bom.maxDepth} |`,
    `| BOM checklist | ${json.bom.checklistFound}/${json.bom.checklistTotal}${json.bom.checklistMissing.length ? ` — missing: ${json.bom.checklistMissing.join('; ')}` : ''} |`,
    `| BOM validation | ${json.bom.validationErrors} errors · ${json.bom.validationWarnings} warnings · ${json.bom.uncoveredRequirements ?? '?'} uncovered requirements |`,
    `| CAD | ${json.cad.complete}/${json.cad.parts} complete · ${json.cad.failed} failed · ${json.cad.parametric} parametric · mean ${json.cad.meanIterations.toFixed(1)} attempts |`,
    `| Assemblies | ${json.assembly.withStep}/${json.assembly.nodes} rendered to STEP |`,
    boards.length
      ? `| Electronics | ${json.electronics.designed}/${json.electronics.boards} boards designed |`
      : '',
    units.length
      ? `| Firmware | ${json.firmware.built}/${json.firmware.units} units build and pass their tests |`
      : '',
    instructions.length
      ? `| Work instructions | ${json.workInstructions.ready}/${json.workInstructions.instructions} ready · ${json.workInstructions.steps} steps · insertion paths ${json.workInstructions.pathsClear} clear, ${json.workInstructions.pathsBlocked} blocked, ${json.workInstructions.pathsUnchecked} unchecked · ${json.workInstructions.created} created as items${json.workInstructions.notCreated.length ? `, ${json.workInstructions.notCreated.length} not created` : ''} |`
      : '',
    checks.length
      ? `| Simulation | ${json.simulation.passed} passed · ${json.simulation.failed} failed · ${json.simulation.couldNotRun} could not run, of ${json.simulation.selected} selected · requirements ${verdicts.verified} verified, ${verdicts.failed} failed, ${verdicts.not_run} not run, ${verdicts.not_covered} not covered |`
      : '',
    rounds.length
      ? `| Correction | ${rounds.length} round${rounds.length === 1 ? '' : 's'} · ${json.simulation.changes.length} change${json.simulation.changes.length === 1 ? '' : 's'} · ended ${json.simulation.correctionState} |`
      : '',
    `| Staged files | ${materialization.stagedFiles} staged on the session · ${materialization.stagedFilesAttached} attached to items |`,
    `| Materialization | ${
      materialization.materialized
        ? `${materialization.mode ?? 'materialized'} → design "${materialization.designName ?? materialization.designId}"${materialization.ecoNumber ? ` via ${materialization.ecoNumber}` : ''} · ${materialization.items} items (${materialization.parts} parts) · ${materialization.bomRelationships} BOM relationships · ${materialization.attachedFiles} files attached`
        : 'not run — the session has no PLM items'
    } |`,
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
    ...(boards.length
      ? [
          '## Circuit boards',
          '| Board | Status | Attempts | Parts | Nets | Size (mm) | ERC errors | Routed | DRC errors | Unconnected | Pins | Issues |',
          '|---|---|---|---|---|---|---|---|---|---|---|---|',
          ...json.electronics.detail.map(
            (b) =>
              `| ${b.name} | ${b.status} | ${b.attempts ?? '—'} | ${b.components} | ${b.nets} | ${b.sizeMm ?? '—'} | ${b.ercErrors ?? '—'} | ${b.routed ?? '—'} | ${b.drcErrors ?? '—'} | ${b.unconnected ?? '—'} | ${b.pins} | ${b.issues.slice(0, 3).join('; ')} |`,
          ),
          '',
        ]
      : []),
    ...(units.length
      ? [
          '## Firmware',
          '| Unit | Status | Target | Attempts | Files | Lines | Tests passed | Tests failed | Flash % | RAM % | Issues |',
          '|---|---|---|---|---|---|---|---|---|---|---|',
          ...json.firmware.detail.map(
            (u) =>
              `| ${u.name} | ${u.status} | ${u.board} | ${u.attempts ?? '—'} | ${u.files} | ${u.lines} | ${u.testsPassed ?? '—'} | ${u.testsFailed ?? '—'} | ${u.flashPercent ?? '—'} | ${u.ramPercent ?? '—'} | ${u.issues.slice(0, 3).join('; ')} |`,
          ),
          '',
        ]
      : []),
    ...(instructions.length
      ? [
          '## Work instructions',
          '| Instruction | Kind | Status | Passes | Steps | Instances | Checks | Blocked paths | Minutes | Issues |',
          '|---|---|---|---|---|---|---|---|---|---|',
          ...json.workInstructions.detail.map(
            (d) =>
              `| ${d.name} | ${d.kind} | ${d.status} | ${d.passes ?? '—'} | ${d.steps} | ${d.instances} | ${d.checks} | ${d.blocked} | ${d.minutes ?? '—'} | ${d.issues.slice(0, 3).join('; ')} |`,
          ),
          ...json.workInstructions.notCreated.map(
            (f: any) => `- Not created: ${f.name} — ${f.reason}`,
          ),
          '',
        ]
      : []),
    ...(checks.length
      ? [
          '## Simulation checks',
          '| Discipline | Check | Kind | Result | Finding | Reqs | Round |',
          '|---|---|---|---|---|---|---|',
          ...json.simulation.detail.map(
            (c) =>
              `| ${c.discipline} | ${c.title} | ${c.kind} | ${c.status} | ${String(
                c.summary ?? '',
              )
                .replace(/\|/g, '/')
                .slice(0, 220)} | ${c.requirements} | ${c.iteration ?? '—'} |`,
          ),
          '',
        ]
      : []),
    ...(json.simulation.changes.length
      ? [
          '## Corrections',
          '| Round | Kind | Target | Status | Instruction | Outcome |',
          '|---|---|---|---|---|---|',
          ...json.simulation.changes.map(
            (c) =>
              `| ${c.round} | ${c.kind} | ${c.target} | ${c.status} | ${String(c.instruction).replace(/\|/g, '/').slice(0, 200)} | ${String(
                c.note ?? '',
              )
                .replace(/\|/g, '/')
                .slice(0, 200)} |`,
          ),
          '',
          ...json.simulation.openFindings.map(
            (f: any) => `- Left open: ${f.checkId} — ${f.reason}`,
          ),
          '',
        ]
      : []),
    validationIssues.length
      ? `## BOM validation issues\n${validationIssues.map((i) => `- [${i.severity}] ${i.message}`).join('\n')}\n`
      : '',
  ]
    .filter((line) => line !== '')
    .join('\n')

  return { json, markdown: md + '\n' }
}
