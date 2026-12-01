// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CollaborativeWorkspace - Main two-panel layout for the design engine
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  CircuitBoard,
  ClipboardCheck,
  Code2,
  Cpu,
  GitBranchPlus,
  GitFork,
  Layers,
  Lightbulb,
  Pause,
  Play,
  X,
} from 'lucide-react'
import { StageIndicator } from './StageIndicator'
import { ArtifactPanel } from './ArtifactPanel'
import { ActivityFeed } from './ActivityFeed'
import { ManufacturingTab } from './ManufacturingTab'
import { MaterializationPreview } from './MaterializationPreview'
import { MaterializationResult } from './MaterializationResult'
import { NewVariantDialog } from './NewVariantDialog'
import { CadGenerationPanel } from './CadGenerationPanel'
import { CadReviewPanel } from './CadReviewPanel'
import { AssemblyPanel } from './AssemblyPanel'
import { AssemblyReviewPanel } from './AssemblyReviewPanel'
import { ElectronicsReviewPanel } from './ElectronicsReviewPanel'
import { FirmwareReviewPanel } from './FirmwareReviewPanel'
import { SimulationPanel } from './SimulationPanel'
import { WorkInstructionsReviewPanel } from './WorkInstructionsReviewPanel'
import type {
  DesignArtifacts,
  DesignSessionStage,
  ItemComment,
  LlmHistoryEntry,
  ReopenableStage,
  MaterializationResult as ResultType,
} from '@/design-engine/types'
import type { SimulationDiscipline } from '@/design-engine/multidomain-types'
import { useDesignEngineStream } from '@/hooks/useDesignEngineStream'
import { useArtifactMutations } from '@/hooks/useArtifactMutations'
import { Button } from '@/components/ui/Button'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { diffBom, diffRequirements } from '@/design-engine/artifact-diff'
import { bomNeedsCad } from '@/design-engine/stage-flow'
import {
  sessionDiffBaseQuery,
  sessionMaterializePreviewQuery,
} from '@/query/options/design-engine'

interface CollaborativeWorkspaceProps {
  sessionId: string
  initialSession: {
    title: string | null
    stage: string
    status: string
    artifacts: DesignArtifacts | null
    llmHistory?: Array<LlmHistoryEntry> | null
  }
}

export function CollaborativeWorkspace({
  sessionId,
  initialSession,
}: CollaborativeWorkspaceProps) {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const stream = useDesignEngineStream({ sessionId })
  const mutations = useArtifactMutations({
    sessionId,
    artifacts: stream.artifacts,
    currentStage: stream.currentStage,
    applyArtifacts: stream.applyArtifacts,
  })

  // The result of a materialization run on this page — or, for a session
  // opened later, the one persisted in its artifacts. Without the fallback a
  // reloaded session forgot it had been materialized: no result panel and no
  // links to the created items.
  const [freshMaterializationResult, setMaterializationResult] =
    useState<ResultType | null>(null)
  const materializationResult: ResultType | null =
    freshMaterializationResult ?? stream.artifacts.materializationResult ?? null
  const [isMaterializing, setIsMaterializing] = useState(false)
  const [materializationError, setMaterializationError] = useState<
    string | null
  >(null)

  // Diff base for review stages: the latest confirmed snapshot of the SAME
  // gate. Exists only after a reopen/re-run — first-pass reviews show no diff.
  // The query is disabled outside the two review gates, so this is undefined
  // everywhere else. A failed read leaves it undefined too: the diff is
  // best-effort and review works without it.
  const { data: diffBase } = useQuery(
    sessionDiffBaseQuery(sessionId, stream.currentStage),
  )

  // Materialization preview: enabled only on that stage, so arriving there is
  // what loads it.
  const { data: materializationPreview, isLoading: isLoadingPreview } =
    useQuery(sessionMaterializePreviewQuery(sessionId, stream.currentStage))

  const requirementsDiff = useMemo(
    () =>
      diffBase && stream.currentStage === 'requirements_review'
        ? diffRequirements(diffBase.requirements, stream.artifacts.requirements)
        : null,
    [diffBase, stream.currentStage, stream.artifacts.requirements],
  )

  const bomDiff = useMemo(
    () =>
      diffBase && stream.currentStage === 'bom_review'
        ? diffBom(diffBase.bom, stream.artifacts.bom)
        : null,
    [diffBase, stream.currentStage, stream.artifacts.bom],
  )

  // Initialize from session data
  useEffect(() => {
    if (initialSession.artifacts) {
      stream.initializeArtifacts(
        initialSession.artifacts,
        initialSession.stage as DesignSessionStage,
        initialSession.llmHistory,
      )
    }
  }, [])

  const handleStartToolset = useCallback(() => {
    stream.sendAction('start_toolset')
  }, [stream])

  const handleResumeToolset = useCallback(() => {
    stream.sendAction('resume')
  }, [stream])

  const handleConfirmToolset = useCallback(() => {
    stream.sendAction('confirm_toolset')
  }, [stream])

  const handleStartRequirements = useCallback(() => {
    stream.sendAction('start_requirements')
  }, [stream])

  const handleStartBom = useCallback(() => {
    stream.sendAction('start_bom')
  }, [stream])

  const handleConfirmRequirements = useCallback(
    (options?: { force?: boolean }) => {
      stream.sendAction('confirm_requirements', { force: options?.force })
    },
    [stream],
  )

  const handleConfirmBom = useCallback(
    (options?: { force?: boolean }) => {
      stream.sendAction('confirm_bom', { force: options?.force })
    },
    [stream],
  )

  const handleStartCadGeneration = useCallback(() => {
    stream.sendAction('start_cad_generation')
  }, [stream])

  const handleConfirmCad = useCallback(() => {
    stream.sendAction('confirm_cad')
  }, [stream])

  const handleStartAssemblyComposition = useCallback(() => {
    stream.sendAction('start_assembly_composition')
  }, [stream])

  const handleConfirmAssembly = useCallback(() => {
    stream.sendAction('confirm_assembly')
  }, [stream])

  const handleToggleCheck = useCallback(
    (checkId: string, selected: boolean) => {
      stream.sendAction('select_checks', { selection: { [checkId]: selected } })
    },
    [stream],
  )

  const handleToggleDiscipline = useCallback(
    (discipline: SimulationDiscipline, selected: boolean) => {
      const selection: Record<string, boolean> = {}
      for (const check of stream.artifacts.simulation?.checks ?? []) {
        if (check.discipline === discipline) selection[check.id] = selected
      }
      stream.sendAction('select_checks', { selection })
    },
    [stream],
  )

  const handleDecideChange = useCallback(
    (changeId: string, decision: 'approved' | 'rejected') => {
      stream.sendAction('decide_changes', {
        decisions: [{ changeId, approved: decision === 'approved' }],
      })
    },
    [stream],
  )

  const stagedFileHref = useCallback(
    (fileId: string) =>
      `/api/v1/design-engine/sessions/${sessionId}/files/${fileId}`,
    [sessionId],
  )

  const handleRegeneratePart = useCallback(
    (tempId: string, feedback?: string) => {
      stream.sendAction('regenerate_part', { tempId, feedback })
    },
    [stream],
  )

  const handleReopenStage = useCallback(
    (targetStage: ReopenableStage) => {
      // Nothing has been written to PLM before materialization, so going
      // back costs only the work done since the gate — which, from a CAD or
      // assembly stage, includes the generated geometry.
      const discards: Record<ReopenableStage, string> = {
        toolset_review:
          'Everything after this gate — requirements, BOM and any generated CAD — reverts to the state approved here.',
        requirements_review:
          'The BOM draft and any generated CAD revert to the state approved at this gate.',
        bom_review:
          'The session returns to BOM review; any generated CAD and assemblies are discarded.',
      }
      const labels: Record<ReopenableStage, string> = {
        toolset_review: 'Toolset',
        requirements_review: 'Requirements',
        bom_review: 'BOM',
      }
      confirm({
        title: `Reopen ${labels[targetStage]} review?`,
        description: `The session moves back to the ${labels[targetStage]} review gate. ${discards[targetStage]}`,
        actionLabel: 'Reopen',
        cancelLabel: 'Cancel',
        variant: 'destructive',
        onConfirm: () => {
          stream.sendAction('reopen_stage', { targetStage })
        },
      })
    },
    [stream, confirm],
  )

  const handleUpdateDescription = useCallback(
    async (description: string) => {
      await fetch(`/api/v1/design-engine/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description }),
      })
    },
    [sessionId],
  )

  const handleUpdateRequirement = mutations.updateRequirement
  const handleAddRequirement = mutations.addRequirement
  const handleUpdateBomNode = mutations.updateNode
  const handleAddBomChild = mutations.addChild

  const handleAnswer = useCallback(
    (questionId: string, answer: string) => {
      stream.sendAction('answer_clarification', { questionId, answer })
    },
    [stream],
  )

  const handleSendMessage = useCallback(
    (message: string) => {
      stream.sendMessage(message)
    },
    [stream],
  )

  // Adding a review comment auto-runs a revision that folds it in. Persist the
  // comment first (so the re-run re-fetches it), then trigger the revise.
  const handleAddComment = useCallback(
    async (
      targetType: ItemComment['targetType'],
      targetTempId: string,
      text: string,
    ) => {
      await mutations.addItemComment(targetType, targetTempId, text)
      stream.requestRevise()
    },
    [mutations, stream],
  )

  const [variantDialogOpen, setVariantDialogOpen] = useState(false)
  const [isForking, setIsForking] = useState(false)
  const handleFork = useCallback(async () => {
    if (isForking) return
    setIsForking(true)
    try {
      const response = await fetch(
        `/api/v1/design-engine/sessions/${sessionId}/fork`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
      )
      if (!response.ok) return
      const data = await response.json()
      const url = data.data?.session?.workspaceUrl
      if (url) navigate({ to: url })
    } finally {
      setIsForking(false)
    }
  }, [sessionId, navigate, isForking])

  const handleMaterialize = async () => {
    setIsMaterializing(true)
    setMaterializationError(null)
    try {
      const response = await fetch(
        `/api/v1/design-engine/sessions/${sessionId}/materialize`,
        { method: 'POST' },
      )
      if (response.ok) {
        const data = await response.json()
        const result = data.data?.result ?? null
        setMaterializationResult(result)
      } else {
        const errorData = await response.json().catch(() => null)
        setMaterializationError(
          errorData?.error?.message ??
            `Materialization failed (${response.status})`,
        )
      }
    } catch (err) {
      setMaterializationError(
        err instanceof Error
          ? err.message
          : 'Network error during materialization',
      )
    } finally {
      setIsMaterializing(false)
    }
  }

  const handleNavigate = (url: string) => {
    navigate({ to: url })
  }

  // Determine if we need the start button
  const showStartToolset = stream.currentStage === 'idle' && !stream.isStreaming
  // Toolset establishment paused mid-run (e.g. after a clarification): offer a
  // way to continue. Hidden while a clarification is still pending — the prompt
  // in the feed drives the resume in that case.
  const showResumeToolset =
    stream.currentStage === 'toolset_establishment' &&
    !stream.isStreaming &&
    !stream.artifacts.pendingClarification
  // A review stage reached with an empty artifact means the drafting run
  // produced nothing: the review panel has nothing to confirm, so keep offering
  // the restart rather than stranding the session there.
  const showStartRequirements =
    (stream.currentStage === 'requirements_drafting' ||
      stream.currentStage === 'requirements_review') &&
    !stream.isStreaming &&
    stream.artifacts.requirements.length === 0
  const showStartBom =
    (stream.currentStage === 'bom_drafting' ||
      (stream.currentStage === 'bom_review' && !stream.artifacts.bom)) &&
    !stream.isStreaming
  // CAD comes after BOM confirmation: the session arrives at
  // 'cad_generation' with nothing running, and a session reloaded there
  // (a dropped stream, a later visit) must be able to carry on — the stage
  // skips the parts it already finished. A pending clarification drives the
  // resume from the feed instead.
  const cadReadyToRun =
    stream.currentStage === 'cad_generation' &&
    !stream.artifacts.pendingClarification
  // A session from when materialization came straight after the BOM is
  // materialized and 'complete' with no CAD yet. It keeps its way on to CAD
  // generation, which attaches to the items it already has.
  const materializedBeforeCad =
    materializationResult !== null &&
    (stream.currentStage === 'complete' ||
      stream.currentStage === 'materialization') &&
    !stream.artifacts.cadGenerationState &&
    bomNeedsCad(stream.artifacts)
  const showGenerateCad =
    (cadReadyToRun || materializedBeforeCad) && !stream.isStreaming
  const showStartAssembly =
    stream.currentStage === 'assembly_composition' && !stream.isStreaming
  // The same for the stages around mechanical CAD: arriving at one (or coming
  // back to one that was interrupted) offers its run, which skips whatever is
  // already done.
  const showStartElectronics =
    stream.currentStage === 'electronics_drafting' && !stream.isStreaming
  const showStartFirmware =
    stream.currentStage === 'firmware_drafting' && !stream.isStreaming
  const showPlanSimulation =
    stream.currentStage === 'simulation' &&
    !stream.isStreaming &&
    !stream.artifacts.simulation
  const simulationHasRun = stream.currentStage === 'simulation_review'
  const showStartWorkInstructions =
    stream.currentStage === 'work_instructions_drafting' && !stream.isStreaming
  const startButton: {
    label: string
    icon: typeof Play
    onClick: () => void
  } | null = showStartToolset
    ? {
        label: 'Start Toolset Establishment',
        icon: Play,
        onClick: handleStartToolset,
      }
    : showStartRequirements
      ? {
          label: 'Start Requirements Analysis',
          icon: Play,
          onClick: handleStartRequirements,
        }
      : showStartBom
        ? { label: 'Start BOM Generation', icon: Play, onClick: handleStartBom }
        : showStartElectronics
          ? {
              label: 'Design the Circuit Boards',
              icon: CircuitBoard,
              onClick: () => stream.sendAction('start_electronics'),
            }
          : showGenerateCad
            ? {
                label: 'Generate CAD Files',
                icon: Cpu,
                onClick: handleStartCadGeneration,
              }
            : showStartAssembly
              ? {
                  label: 'Start Assembly Composition',
                  icon: Layers,
                  onClick: handleStartAssemblyComposition,
                }
              : showStartFirmware
                ? {
                    label: 'Write the Firmware',
                    icon: Code2,
                    onClick: () => stream.sendAction('start_firmware'),
                  }
                : showPlanSimulation
                  ? {
                      label: 'Plan the Simulation Checks',
                      icon: Activity,
                      onClick: () => stream.sendAction('plan_simulation'),
                    }
                  : showStartWorkInstructions
                    ? {
                        label: 'Write the Work Instructions',
                        icon: ClipboardCheck,
                        onClick: () =>
                          stream.sendAction('start_work_instructions'),
                      }
                    : null

  return (
    <div className="h-[calc(100dvh-3rem)] flex flex-col overflow-hidden bg-white dark:bg-slate-900">
      {/* Top bar */}
      <div className="flex-shrink-0 flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-4 py-2">
        <div className="flex items-center gap-3">
          <Lightbulb className="h-5 w-5 text-cyan-500" />
          <h1 className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate max-w-md">
            {initialSession.title ?? 'Design Session'}
          </h1>
        </div>
        <StageIndicator
          currentStage={stream.currentStage}
          artifacts={stream.artifacts}
          materialized={materializationResult !== null}
          onReopen={handleReopenStage}
          reopenDisabled={
            stream.isStreaming ||
            stream.currentStage === 'complete' ||
            materializationResult !== null
          }
        />
        <div className="flex items-center gap-2">
          {stream.isStreaming && (
            <Button
              variant="ghost"
              size="sm"
              onClick={stream.pause}
              className="h-7 text-xs gap-1"
            >
              <Pause className="h-3 w-3" />
              Pause
            </Button>
          )}
          {materializationResult !== null && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setVariantDialogOpen(true)}
              disabled={stream.isStreaming}
              className="h-7 text-xs gap-1"
              title="Start a new design based on this one, with a stated change"
            >
              <GitBranchPlus className="h-3 w-3" />
              New variant
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleFork}
            disabled={stream.isStreaming || isForking}
            className="h-7 text-xs gap-1"
            title="Copy this session to explore an alternative without changing this one"
          >
            <GitFork className="h-3 w-3" />
            {isForking ? 'Forking…' : 'Fork'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate({ to: '/' })}
            className="h-7 text-xs gap-1"
          >
            <X className="h-3 w-3" />
            Close
          </Button>
        </div>
      </div>

      <NewVariantDialog
        sessionId={sessionId}
        designName={materializationResult?.designName}
        open={variantDialogOpen}
        onOpenChange={setVariantDialogOpen}
      />

      {/* Main content: two-panel layout */}
      <div className="flex-1 grid grid-cols-[3fr_2fr] min-h-0">
        {/* Left panel: Artifacts */}
        <div className="border-r border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
          {stream.currentStage === 'toolset_establishment' ||
          stream.currentStage === 'toolset_review' ? (
            <div className="p-4 overflow-y-auto flex-1">
              <ManufacturingTab
                toolset={stream.artifacts.toolset}
                bom={stream.artifacts.bom}
                currentStage={stream.currentStage}
                onConfirmToolset={handleConfirmToolset}
              />
            </div>
          ) : stream.currentStage === 'electronics_drafting' ||
            stream.currentStage === 'electronics_review' ? (
            <div className="p-4 overflow-y-auto flex-1">
              <ElectronicsReviewPanel
                electronics={stream.artifacts.electronics}
                isStreaming={
                  stream.isStreaming ||
                  stream.currentStage === 'electronics_drafting'
                }
                onRevise={(tempId, feedback) =>
                  stream.sendAction('revise_board', { tempId, feedback })
                }
                onConfirm={() => stream.sendAction('confirm_electronics')}
                fileHref={stagedFileHref}
              />
            </div>
          ) : stream.currentStage === 'firmware_drafting' ||
            stream.currentStage === 'firmware_review' ? (
            <div className="p-4 overflow-y-auto flex-1">
              <FirmwareReviewPanel
                firmware={stream.artifacts.firmware}
                isStreaming={
                  stream.isStreaming ||
                  stream.currentStage === 'firmware_drafting'
                }
                onRevise={(tempId, feedback) =>
                  stream.sendAction('revise_firmware', { tempId, feedback })
                }
                onConfirm={() => stream.sendAction('confirm_firmware')}
              />
            </div>
          ) : stream.currentStage === 'work_instructions_drafting' ||
            stream.currentStage === 'work_instructions_review' ? (
            <div className="p-4 overflow-y-auto flex-1">
              <WorkInstructionsReviewPanel
                workInstructions={stream.artifacts.workInstructions}
                isStreaming={
                  stream.isStreaming ||
                  stream.currentStage === 'work_instructions_drafting'
                }
                onRevise={(tempId, feedback) =>
                  stream.sendAction('revise_work_instruction', {
                    tempId,
                    feedback,
                  })
                }
                onConfirm={() => stream.sendAction('confirm_work_instructions')}
              />
            </div>
          ) : stream.currentStage === 'simulation' ||
            stream.currentStage === 'simulation_review' ? (
            <div className="p-4 overflow-y-auto flex-1">
              <SimulationPanel
                simulation={stream.artifacts.simulation}
                iteration={stream.artifacts.iteration}
                requirements={stream.artifacts.requirements}
                isStreaming={stream.isStreaming}
                hasRun={simulationHasRun}
                onToggleCheck={handleToggleCheck}
                onToggleDiscipline={handleToggleDiscipline}
                onRun={() => stream.sendAction('run_simulation')}
                onDecideChange={handleDecideChange}
                onContinueCorrection={() => stream.sendAction('run_correction')}
                onConfirm={() => stream.sendAction('confirm_simulation')}
              />
            </div>
          ) : stream.currentStage === 'assembly_review' &&
            stream.artifacts.bom ? (
            <div className="p-4 overflow-y-auto flex-1">
              <AssemblyReviewPanel
                rootAssembly={stream.artifacts.bom.rootAssembly}
                onConfirmAssembly={handleConfirmAssembly}
                onRecompose={handleStartAssemblyComposition}
                alreadyMaterialized={materializationResult !== null}
              />
            </div>
          ) : stream.currentStage === 'assembly_composition' &&
            stream.artifacts.bom ? (
            <div className="p-4 overflow-y-auto flex-1">
              <AssemblyPanel
                rootAssembly={stream.artifacts.bom.rootAssembly}
                cadState={stream.artifacts.cadGenerationState}
              />
            </div>
          ) : stream.currentStage === 'cad_review' && stream.artifacts.bom ? (
            <div className="p-4 overflow-y-auto flex-1">
              <CadReviewPanel
                rootAssembly={stream.artifacts.bom.rootAssembly}
                onRegeneratePart={handleRegeneratePart}
                onConfirmCad={handleConfirmCad}
                isRegenerating={stream.isStreaming}
              />
            </div>
          ) : stream.currentStage === 'cad_generation' &&
            stream.artifacts.bom ? (
            <div className="p-4 overflow-y-auto flex-1">
              <CadGenerationPanel
                rootAssembly={stream.artifacts.bom.rootAssembly}
                cadState={stream.artifacts.cadGenerationState}
              />
            </div>
          ) : (stream.currentStage === 'complete' ||
              stream.currentStage === 'materialization') &&
            materializationResult ? (
            <div className="p-4 overflow-y-auto flex-1">
              <MaterializationResult
                result={materializationResult}
                onNavigate={handleNavigate}
                onStartNew={() => navigate({ to: '/' })}
              />
            </div>
          ) : stream.currentStage === 'materialization' ? (
            <div className="p-4 overflow-y-auto flex-1">
              <MaterializationPreview
                preview={materializationPreview ?? null}
                isLoading={isLoadingPreview}
                onMaterialize={handleMaterialize}
                isMaterializing={isMaterializing}
              />
            </div>
          ) : (
            <ArtifactPanel
              artifacts={stream.artifacts}
              currentStage={stream.currentStage}
              isStreaming={stream.isStreaming}
              onUpdateDescription={handleUpdateDescription}
              onUpdateRequirement={handleUpdateRequirement}
              onAddRequirement={handleAddRequirement}
              onSetRequirementReviewStatus={
                mutations.setRequirementReviewStatus
              }
              onAcceptAllRequirements={mutations.acceptAllRequirements}
              onConfirmRequirements={handleConfirmRequirements}
              onConfirmBom={handleConfirmBom}
              onUpdateBomNode={handleUpdateBomNode}
              onRejectBomNode={mutations.rejectNode}
              onSetBomNodeReviewStatus={mutations.setNodeReviewStatus}
              onAcceptAllBomNodes={mutations.acceptAllNodes}
              onAddBomChild={handleAddBomChild}
              requirementsDiff={requirementsDiff}
              bomDiff={bomDiff}
              onAddComment={handleAddComment}
              onSetCommentResolved={mutations.setItemCommentResolved}
              className="flex-1"
            />
          )}
        </div>

        {/* Right panel: Activity Feed */}
        <div className="overflow-hidden flex flex-col">
          {/* Resume controls when toolset establishment paused mid-run */}
          {showResumeToolset && (
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 space-y-2">
              <Button
                variant="default"
                onClick={handleResumeToolset}
                className="w-full gap-2"
              >
                <Play className="h-4 w-4" />
                Continue Toolset Establishment
              </Button>
              <Button
                variant="ghost"
                onClick={handleStartRequirements}
                className="w-full text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                Skip toolset — go straight to Requirements
              </Button>
            </div>
          )}

          {/* Start button for whichever stage is waiting to run */}
          {startButton && (
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 space-y-2">
              <Button
                variant="default"
                onClick={startButton.onClick}
                className="w-full gap-2"
              >
                <startButton.icon className="h-4 w-4" />
                {startButton.label}
              </Button>
              {showStartToolset && (
                <Button
                  variant="ghost"
                  onClick={handleStartRequirements}
                  className="w-full text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  Skip toolset — go straight to Requirements
                </Button>
              )}
            </div>
          )}

          <ActivityFeed
            events={stream.events}
            isStreaming={stream.isStreaming}
            onAnswer={handleAnswer}
            onSendMessage={handleSendMessage}
            currentStage={stream.currentStage}
            clarificationContext={(() => {
              const pending = stream.artifacts.pendingClarification
              if (!pending?.context) return undefined
              const stageLabel = pending.context.stage.replace(/_/g, ' ')
              return {
                questionId: pending.id,
                label: pending.context.nodeName
                  ? `${stageLabel} — about "${pending.context.nodeName}"`
                  : stageLabel,
              }
            })()}
            className="flex-1"
          />

          {/* Error display */}
          {(stream.error || materializationError) && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border-t border-red-200 dark:border-red-800 text-xs text-red-600 dark:text-red-400">
              {stream.error || materializationError}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
