// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Assembly Composition Stage Processor
 *
 * Composes assemblies bottom-up: for each assembly node where all children
 * have STEP files, generates an assembly plan via LLM, serializes it to a
 * FreeCAD assembly script (the plan's portable record), and renders the
 * composed STEP via the CadQuery/OCCT worker (generation.cad.assemble).
 *
 * Like part CAD, this runs before materialization: the composed STEP is
 * staged against the session and the assembly's BOM node, and attached to
 * the assembly item when materialization creates it. A session materialized
 * under the old order attaches straight to its item instead.
 *
 * Multi-level assemblies are processed in topological order (leaves first);
 * a composed sub-assembly's STEP + bounding box feed its parent's planning.
 */

import { DesignSessionService } from '../session-service'
import { assemblyFileTarget, sessionFileTargets } from '../session-file-targets'
import { nodeBoundingBox, nodeStepFileKey } from '../bom-structure'
import { unresolvedComments } from '../types'
import type { DesignSession } from '../session-service'
import type { BomNodeDraft, DesignArtifacts, StageEvent } from '../types'
import type {
  AssemblyChildData,
  AssemblyClarificationRequest,
} from '@/cad-generation/assembly-planner'
import type { Surroundings } from '@/cad-generation/assembly-surroundings'
import type { AssemblyPlan } from '@/cad-generation/types'
import { AssemblyPlanner } from '@/cad-generation/assembly-planner'
import {
  describeContents,
  describeSurroundings,
} from '@/cad-generation/assembly-surroundings'
import {
  computeAssemblyOrder,
  getUnreadyChildren,
  hasComposableGeometry,
  isAssemblyReady,
} from '@/cad-generation/assembly-order'
import { validateAssemblyReadiness } from '@/cad-generation/assembly-validator'
import { generateAssemblyScript } from '@/cad-generation/assembly-script'
import { computeExposedInterfaces } from '@/cad-generation/interface-propagation'
import {
  checkAssemblyPlan,
  renderAssemblyStep,
} from '@/cad-generation/assembly-render'
import {
  MAX_PLAN_REVISIONS,
  computeExposedFrames,
  planToPlannerJson,
  summarizeVerification,
} from '@/cad-generation/assembly-verification'
import { UsageAccumulator, recordLlmUsage } from '@/ai/usage'

/** How composing one node ended. */
type ComposeOutcome = 'composed' | 'skipped' | 'failed' | 'deferred' | 'paused'

export async function* runAssemblyCompositionStage(
  session: DesignSession,
  signal?: AbortSignal,
  options: {
    /**
     * Nobody is there to answer: the planner is given no way to ask, and
     * must place the parts on what it knows. Set by the correction loop,
     * where a question would leave the product with no assembly at all.
     */
    unattended?: boolean
  } = {},
): AsyncGenerator<StageEvent> {
  const isResuming = session.stage === 'assembly_composition'
  if (!isResuming) {
    yield { type: 'stage_change', stage: 'assembly_composition' }
    await DesignSessionService.updateStage(session.id, 'assembly_composition')
  }

  const artifacts: DesignArtifacts = session.artifacts ?? {
    description: '',
    requirements: [],
    bom: null,
    clarifications: [],
    userMessages: [],
  }

  if (!artifacts.bom) {
    yield { type: 'error', message: 'No BOM found for assembly composition' }
    return
  }

  const rootAssembly = artifacts.bom.rootAssembly

  // Where composed STEPs are registered: staged on the session, or — for a
  // session materialized under the old order — on its items' branch.
  const targets = await sessionFileTargets(session.id, artifacts)

  // One accumulator for the whole run, as the BOM stage does: the planner is
  // called once per assembly node, but a stage run is one *run* however many
  // requests it takes, and a row per node would multiply-count it. The planner
  // only feeds this; the single row is written in the finally below.
  const usage = new UsageAccumulator()
  const startedAt = Date.now()
  // Null until a planner call actually resolved a provider — which is also the
  // signal that a request went out. A run that composes nothing (no assemblies,
  // every node already complete on a resume, all skipped for want of geometry)
  // never reaches the planner, and a usage row for it would claim an LLM call
  // that never happened. Object wrapper because the planner sets it from a
  // callback, which TS's flow analysis does not see.
  const usageProviderRef: {
    current: { provider: string | null; model: string | null } | null
  } = { current: null }

  try {
    // Compute bottom-up processing order
    const assemblyOrder = computeAssemblyOrder(rootAssembly)

    if (assemblyOrder.length === 0) {
      yield {
        type: 'llm_text',
        text: 'No assemblies found to compose.',
      }
      yield { type: 'stage_change', stage: 'assembly_review' }
      await DesignSessionService.updateStage(session.id, 'assembly_review')
      return
    }

    // Update state
    if (artifacts.cadGenerationState) {
      artifacts.cadGenerationState.status = 'assembling'
      artifacts.cadGenerationState.assembliesTotal = assemblyOrder.length
      artifacts.cadGenerationState.assembliesCompleted = 0
      artifacts.cadGenerationState.assembliesFailed = 0
    }

    // Persisted here, like every other artifact_update this generator
    // yields: the SSE route no longer writes artifacts on the stream's
    // behalf, so an event without its own persist would be display-only
    // state that a reconnect loses.
    await DesignSessionService.updateArtifacts(session.id, artifacts)

    yield {
      type: 'artifact_update',
      artifacts: { cadGenerationState: artifacts.cadGenerationState },
    }

    let completed = 0
    let failed = 0
    // Nodes with no child geometry to place. Not failures, and not composed:
    // counting them as composed reported "4/4 assemblies composed" for a run
    // in which every part had failed and nothing was rendered.
    let skipped = 0

    /**
     * Compose one assembly node: plan, verify, revise, render.
     *
     * `surroundings` is given when the node is a deferred group being
     * composed with its parent — see `assembly-surroundings.ts`. The node's
     * own deferred children are composed in here too, once this node's plan
     * says where everything else is.
     */
    const composeNode = async function* (
      assemblyNode: BomNodeDraft,
      surroundings?: Surroundings,
    ): AsyncGenerator<StageEvent, ComposeOutcome> {
      // What marks this node as a group composed with its parent. Kept on
      // every status it passes through: a later run must not try to compose
      // it on its own.
      const deferredMark = surroundings
        ? {
            deferred: true as const,
            deferReason: assemblyNode.assemblyComposition?.deferReason,
          }
        : {}
      const deferredChildren = assemblyNode.children.filter(
        (child) => child.assemblyComposition?.deferred,
      )
      const directChildren = assemblyNode.children.filter(
        (child) =>
          !child.assemblyComposition?.deferred && !!nodeStepFileKey(child),
      )

      // Check if any children have geometry to compose
      if (directChildren.length === 0 && deferredChildren.length === 0) {
        yield {
          type: 'llm_text',
          text: `Skipping assembly "${assemblyNode.name}" — no children have STEP geometry (e.g. all Purchase parts).`,
        }
        // Not a failure — this assembly simply has no physical geometry
        assemblyNode.assemblyComposition = {
          status: 'complete',
          errorMessage: 'No composable geometry — non-physical assembly',
        }
        skipped++
        return 'skipped'
      }

      // Check readiness (all Manufacture parts must have CAD complete)
      if (!isAssemblyReady(assemblyNode)) {
        const unready = getUnreadyChildren(assemblyNode)
        yield {
          type: 'llm_text',
          text: `Skipping assembly "${assemblyNode.name}" — children not ready: ${unready.join(', ')}`,
        }
        failed++
        assemblyNode.assemblyComposition = {
          ...deferredMark,
          status: 'failed',
          errorMessage: `Children not ready: ${unready.join(', ')}`,
        }
        return 'failed'
      }

      // Validate readiness
      const readiness = validateAssemblyReadiness(assemblyNode)
      if (!readiness.valid) {
        const errors = readiness.issues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
          .join('; ')
        yield {
          type: 'llm_text',
          text: `Cannot compose "${assemblyNode.name}": ${errors}`,
        }
        failed++
        assemblyNode.assemblyComposition = {
          ...deferredMark,
          status: 'failed',
          errorMessage: errors,
        }
        return 'failed'
      }

      yield {
        type: 'llm_text',
        text: surroundings
          ? `Planning "${assemblyNode.name}" against the rest of the assembly...`
          : `Planning assembly: ${assemblyNode.name}...`,
      }

      assemblyNode.assemblyComposition = { ...deferredMark, status: 'planning' }

      try {
        // Build child data for the planner (only children with STEP files)
        const toChildData = (child: BomNodeDraft): AssemblyChildData => ({
          tempId: child.tempId,
          name: child.name,
          stepFileKey: nodeStepFileKey(child) ?? '',
          quantity: child.quantity,
          partType: child.partType,
          // Sub-assemblies carry their bounds on assemblyComposition
          boundingBox: nodeBoundingBox(child),
          // A part's frames come from its CAD script; a sub-assembly's are
          // its children's unconsumed frames, carried up in its own
          // coordinates when it was composed.
          frames:
            child.cadGeneration?.interfaceFrames ??
            child.assemblyComposition?.exposedFrames,
          // What a sub-assembly holds, and where: its box alone does not
          // say where inside it the thing a sibling bolts to is.
          contents: describeContents(child),
          interfaces: (child.interfaces ?? []).map((i) => ({
            id: i.id,
            description: i.description,
            mateType: i.mateType,
            locationHint: i.locationHint,
            geometry: i.geometry,
          })),
        })
        const childData: Array<AssemblyChildData> =
          directChildren.map(toChildData)

        // Plan assembly via LLM, folding in unresolved comments on this node
        // and any clarifications already answered for this stage.
        const assemblyNotes = unresolvedComments(
          artifacts.itemComments,
          'bom_node',
          assemblyNode.tempId,
        ).map((c) => c.text)
        const priorClarifications = artifacts.clarifications
          .filter((c) => c.stage === 'assembly_composition')
          .map((c) => ({ question: c.question, answer: c.answer }))

        // A grouping below the top may turn out to be no unit at all. Only
        // the planner can tell, and only on its first look: a group already
        // being composed with its parent has nowhere further to defer to.
        const mayDefer =
          !surroundings &&
          assemblyNode !== rootAssembly &&
          assemblyNode.partType === 'Phantom'

        let clarificationRequest: AssemblyClarificationRequest | null = null
        // An object, because it is set from a callback, which TS's flow
        // analysis does not see.
        const deferral: { reason: string | null } = { reason: null }
        const planOnce = (revision?: {
          previousPlanJson: string
          findings: Array<string>
        }) =>
          AssemblyPlanner.planAssembly(
            assemblyNode,
            childData,
            artifacts.description,
            session.programId,
            {
              userNotes: assemblyNotes.length > 0 ? assemblyNotes : undefined,
              priorClarifications:
                priorClarifications.length > 0
                  ? priorClarifications
                  : undefined,
              // A revision is fixing a measured fault, not asking the user;
              // and a group planned with the product in view has what a
              // question would have asked for.
              onClarification:
                revision || surroundings || options.unattended
                  ? undefined
                  : (request) => {
                      clarificationRequest = request
                    },
              onDefer:
                mayDefer && !revision
                  ? (reason) => {
                      deferral.reason = reason
                    }
                  : undefined,
              surroundings,
              usage,
              onProviderResolved: (resolved) => {
                usageProviderRef.current = resolved
              },
              signal,
              revision,
            },
          )

        // A node holding only deferred groups has nothing of its own to
        // plan: the groups are placed against each other, in turn.
        const firstPlan: AssemblyPlan | null =
          childData.length === 0
            ? {
                assemblyTempId: assemblyNode.tempId,
                reasoning:
                  'Holds only loose groups, each placed in these coordinates.',
                placements: [],
              }
            : await planOnce()

        if (!firstPlan && deferral.reason !== null) {
          const reason = deferral.reason
          assemblyNode.assemblyComposition = {
            status: 'pending',
            deferred: true,
            deferReason: reason,
          }
          yield {
            type: 'llm_text',
            text: `"${assemblyNode.name}" is a loose group${reason ? ` (${reason})` : ''} — it will be placed with the rest of its parent assembly in view.`,
          }
          return 'deferred'
        }

        // The planner asked the user instead of planning: pause the stage.
        // On answer_clarification the stage re-runs, skips completed
        // assemblies, and re-plans this node with the answer in context.
        if (!firstPlan) {
          const request =
            clarificationRequest as AssemblyClarificationRequest | null
          if (!request) {
            throw new Error('Assembly planner returned no plan')
          }
          assemblyNode.assemblyComposition = { status: 'pending' }
          artifacts.pendingClarificationId = request.questionId
          artifacts.pendingClarification = {
            id: request.questionId,
            question: request.question,
            options: request.options,
            multiSelect: request.multiSelect,
            context: {
              stage: 'assembly_composition',
              nodeTempId: assemblyNode.tempId,
              nodeName: assemblyNode.name,
            },
          }
          await DesignSessionService.updateArtifacts(session.id, artifacts)

          yield {
            type: 'clarification_needed',
            questionId: request.questionId,
            question: request.question,
            options: request.options,
            multiSelect: request.multiSelect,
          }
          yield { type: 'paused', reason: 'Waiting for your answer...' }
          return 'paused'
        }

        if (firstPlan.placements.length === 0 && childData.length > 0) {
          throw new Error('Assembly plan has no placements')
        }

        // Null only for a session materialized under the old order whose
        // item or branch cannot be resolved: there is nowhere to attach a
        // file then. A staged render always has a target.
        const renderTarget = assemblyFileTarget(targets, assemblyNode)
        const renderChildren = childData.map((c) => ({
          tempId: c.tempId,
          name: c.name,
          stepFileKey: c.stepFileKey,
        }))

        // Verify, then revise: place the parts on the worker, measure what
        // collides and what touches nothing, and hand those findings back to
        // the planner. The best plan seen is kept — a revision can make
        // things worse, and then the earlier plan is the one rendered.
        // Children a mapping ties to another child that has geometry here.
        // A loose group expects none of them to touch: that is what makes
        // it one.
        const withGeometry = new Set(childData.map((c) => c.tempId))
        const expectedConnected = new Set<string>()
        if (!surroundings) {
          for (const mapping of assemblyNode.interfaceMappings ?? []) {
            if (
              withGeometry.has(mapping.partATempId) &&
              withGeometry.has(mapping.partBTempId)
            ) {
              expectedConnected.add(mapping.partATempId)
              expectedConnected.add(mapping.partBTempId)
            }
          }
        }

        let plan = firstPlan
        let verification = summarizeVerification(plan, null, expectedConnected)
        let best = { plan, verification }
        // A check stores nothing and needs no target of its own; it is
        // skipped only where the render will be, so a plan is never revised
        // against geometry for a node that ends script-only.
        const canCheck = renderTarget !== null

        for (let revision = 0; childData.length > 0; revision++) {
          if (signal?.aborted) break
          if (canCheck) {
            const check = await checkAssemblyPlan({
              plan,
              assemblyName: assemblyNode.name,
              children: renderChildren,
              userId: session.userId,
              signal,
            })
            verification = summarizeVerification(plan, check, expectedConnected)
          } else {
            verification = summarizeVerification(plan, null, expectedConnected)
          }
          verification.revisions = revision
          if (verification.score < best.verification.score || revision === 0) {
            best = { plan, verification }
          }

          if (verification.findings.length === 0) break
          yield {
            type: 'llm_text',
            text: `Assembly "${assemblyNode.name}" check (pass ${revision + 1}): ${verification.findings.length} issue(s) — ${verification.findings.slice(0, 3).join(' ')}`,
          }
          if (revision >= MAX_PLAN_REVISIONS) break

          const revised = await planOnce({
            previousPlanJson: planToPlannerJson(plan),
            findings: verification.findings,
          })
          if (!revised || revised.placements.length === 0) break
          plan = revised
        }
        plan = best.plan
        verification = best.verification

        // Now that this assembly's own parts are placed, its loose groups
        // can be: each is planned in these coordinates against everything
        // placed so far — the groups before it included — and then stands
        // here exactly as planned.
        let groupsPlaced = 0
        for (const group of deferredChildren) {
          if (signal?.aborted) break
          const outcome = yield* composeNode(
            group,
            describeSurroundings(assemblyNode, plan),
          )
          if (outcome === 'paused') return 'paused'
          const stepFileKey = nodeStepFileKey(group)
          if (outcome !== 'composed' || !stepFileKey) continue
          const groupData = toChildData(group)
          childData.push(groupData)
          renderChildren.push({
            tempId: group.tempId,
            name: group.name,
            stepFileKey,
          })
          plan = {
            ...plan,
            placements: [
              ...plan.placements,
              {
                tempId: group.tempId,
                partName: group.name,
                stepFileKey,
                transform: {
                  translation: { x: 0, y: 0, z: 0 },
                  rotation: { x: 0, y: 0, z: 0 },
                },
                quantity: 1,
                instance: 1,
                source: { kind: 'fixed' },
              },
            ],
          }
          groupsPlaced++
        }
        if (plan.placements.length === 0) {
          throw new Error('Nothing in this assembly could be placed')
        }
        // Measured once more with the groups in: what they run into is
        // reported, though not revised here.
        if (groupsPlaced > 0 && canCheck && !signal?.aborted) {
          const check = await checkAssemblyPlan({
            plan,
            assemblyName: assemblyNode.name,
            children: renderChildren,
            userId: session.userId,
            signal,
          })
          const revisions = verification.revisions
          verification = summarizeVerification(plan, check, expectedConnected)
          verification.revisions = revisions
        }

        // Serialize the plan to a FreeCAD script — the human-readable record
        // of the composition, kept beside the JSON plan on the node.
        const script = generateAssemblyScript(plan, assemblyNode.name)

        // Frames this assembly offers its parent: every child frame its own
        // mates did not consume, moved into this assembly's coordinates.
        const exposedFrames = computeExposedFrames(plan, childData)
        const recorded = {
          ...deferredMark,
          assemblyPlan: JSON.stringify(plan),
          assemblyScript: script.source,
          exposedFrames,
          verification: {
            revisions: verification.revisions,
            findings: verification.findings,
            interferences: verification.interferences,
            interferenceVolumeMm3: verification.interferenceVolumeMm3,
            checked: verification.checked,
          },
        }

        assemblyNode.assemblyComposition = { status: 'rendering', ...recorded }

        yield {
          type: 'llm_text',
          text: `Planned "${assemblyNode.name}": ${plan.placements.length} placement(s), ${plan.placements.filter((p) => p.source?.kind === 'mate').length} by mate${verification.checked ? `, ${verification.interferences.length} interfering pair(s) after ${verification.revisions} revision(s)` : ''}.`,
        }

        // Compute exposed interfaces for parent-level use
        const exposed = computeExposedInterfaces(assemblyNode)
        if (exposed.length > 0) {
          yield {
            type: 'llm_text',
            text: `Assembly "${assemblyNode.name}" exposes ${exposed.length} interface(s) for parent assembly.`,
          }
        }

        // Render the composed STEP via the CadQuery/OCCT worker. With nowhere
        // to attach the file, fall back to the script-only result rather
        // than failing the node.
        if (!renderTarget) {
          assemblyNode.assemblyComposition = {
            status: 'code_only',
            ...recorded,
          }
          yield {
            type: 'llm_text',
            text: `No materialized item or branch for "${assemblyNode.name}" — keeping the plan and assembly script only, no STEP rendered.`,
          }
          completed++
          return 'composed'
        }

        yield {
          type: 'llm_text',
          text: `Rendering assembly "${assemblyNode.name}" (${plan.placements.length} placements)...`,
        }

        const rendered = await renderAssemblyStep({
          plan,
          assemblyName: assemblyNode.name,
          children: renderChildren,
          target: renderTarget,
          userId: session.userId,
          signal,
        })

        assemblyNode.assemblyComposition = {
          status: 'complete',
          ...recorded,
          assemblyStepFileKey: rendered.vaultFileId,
          boundingBox: rendered.boundingBox,
        }

        yield {
          type: 'llm_text',
          text: `Assembly "${assemblyNode.name}" composed → ${rendered.fileName}.`,
        }
        completed++
        return 'composed'
      } catch (error) {
        const errMsg =
          error instanceof Error ? error.message : 'Assembly composition failed'
        yield {
          type: 'llm_text',
          text: `Failed to compose "${assemblyNode.name}": ${errMsg}`,
        }
        // Preserve any plan/script captured before the failure
        assemblyNode.assemblyComposition = {
          ...assemblyNode.assemblyComposition,
          ...deferredMark,
          status: 'failed',
          errorMessage: errMsg,
        }
        failed++
        return 'failed'
      }
    }

    for (const assemblyNode of assemblyOrder) {
      if (signal?.aborted) break

      // Resume-idempotent: skip assemblies that already composed (a
      // clarification pause must not redo finished work). Legacy
      // 'code_only' nodes are NOT skipped — re-running now renders the
      // geometry they never got.
      const priorStatus = assemblyNode.assemblyComposition?.status

      // A loose group is composed by its parent, with the parent's other
      // parts in view, and never here — including on a later run, where the
      // parent recomposing is what recomposes it.
      if (
        assemblyNode.assemblyComposition?.deferred &&
        assemblyNode !== rootAssembly
      ) {
        continue
      }

      // …but "complete" with no STEP means it was skipped for want of child
      // geometry. If geometry has appeared since (failed parts regenerated),
      // that skip is stale and the node composes now; otherwise the parent
      // would be built around a hole where this sub-assembly should be.
      const skippedEarlier =
        priorStatus === 'complete' &&
        !assemblyNode.assemblyComposition?.assemblyStepFileKey
      if (
        priorStatus === 'complete' &&
        !(skippedEarlier && hasComposableGeometry(assemblyNode))
      ) {
        if (skippedEarlier) skipped++
        else {
          // …and the groups it composed with it.
          completed +=
            1 +
            assemblyNode.children.filter(
              (child) =>
                child.assemblyComposition?.deferred &&
                child.assemblyComposition.status === 'complete',
            ).length
        }
        continue
      }

      const outcome = yield* composeNode(assemblyNode)
      if (outcome === 'paused') return

      // Update progress
      if (artifacts.cadGenerationState) {
        artifacts.cadGenerationState.assembliesCompleted =
          completed + failed + skipped
        artifacts.cadGenerationState.assembliesFailed = failed
      }

      yield {
        type: 'artifact_update',
        artifacts: {
          bom: artifacts.bom,
          cadGenerationState: artifacts.cadGenerationState,
        },
      }

      await DesignSessionService.updateArtifacts(session.id, artifacts)
    }

    // A loose group whose parent never composed was never placed at all.
    for (const node of assemblyOrder) {
      const composition = node.assemblyComposition
      if (composition?.deferred && composition.status === 'pending') {
        node.assemblyComposition = {
          ...composition,
          status: 'failed',
          errorMessage:
            'A loose group is placed with its parent assembly, and the parent could not be composed',
        }
        failed++
      }
    }

    // Finalize
    if (artifacts.cadGenerationState) {
      artifacts.cadGenerationState.status =
        failed === assemblyOrder.length ? 'failed' : 'complete'
      artifacts.cadGenerationState.completedAt = new Date().toISOString()
    }

    // The final status also persists itself — this was the second event
    // (with the 'assembling' transition above) that only the deleted route
    // write used to save.
    await DesignSessionService.updateArtifacts(session.id, artifacts)

    yield {
      type: 'artifact_update',
      artifacts: { cadGenerationState: artifacts.cadGenerationState },
    }

    yield { type: 'stage_change', stage: 'assembly_review' }
    await DesignSessionService.updateStage(session.id, 'assembly_review')

    yield {
      type: 'stage_complete',
      stage: 'assembly_review',
      summary: `Assembly composition complete: ${completed}/${assemblyOrder.length} assemblies composed${skipped > 0 ? `, ${skipped} skipped (no part geometry to place)` : ''}${failed > 0 ? `, ${failed} failed` : ''}.`,
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Assembly composition stage failed'
    yield { type: 'error', message }
    await DesignSessionService.updateStatus(session.id, 'failed', message)
  } finally {
    // One row for the whole run, whatever ended it — a run that died mid-plan
    // still spent the tokens it spent, and these rows are what
    // `enforceMonthlyTokenBudget` sums, so an unwritten one is spend that
    // escapes the budget rather than merely missing telemetry.
    const resolved = usageProviderRef.current
    if (resolved) {
      const totals = usage.totals
      await recordLlmUsage({
        userId: session.userId,
        // The ai_chat_sessions row, not the design session — that is what
        // ai_usage_logs.session_id references.
        sessionId: session.aiChatSessionId,
        programId: session.programId,
        provider: resolved.provider,
        model: resolved.model,
        inputTokens: totals.inputTokens,
        outputTokens: totals.outputTokens,
        durationMs: Date.now() - startedAt,
      })
    }
  }
}
