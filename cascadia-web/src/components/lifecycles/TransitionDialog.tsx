// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Check, Loader2 } from 'lucide-react'
import { ReleaseFieldChanges } from './ReleaseFieldChanges'
import { ReleaseLineChanges } from './ReleaseLineChanges'
import { inReadingOrder } from './release-order'
import { TraceImpactSummary } from './TraceImpactSummary'
import { transitionDialog_i18n_namespace } from './TransitionDialog.i18n'
import type {
  AvailableTransition,
  LifecycleState,
} from '@cascadia/commons/lifecycles/types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
} from '@/components/ui'
import { cn } from '@/utils'
import { changeOrderReleasePreviewQuery } from '@/query/options/change-orders'

interface TransitionDialogProps {
  isOpen: boolean
  onClose: () => void
  changeOrderId: string
  changeOrderNumber: string
  currentState: LifecycleState
  availableTransitions: Array<AvailableTransition>
  allStates: Array<LifecycleState>
  /** The transition the user clicked, preselected on open */
  initialTransitionId?: string | null
  onConfirm: (toStateId: string, comments?: string) => Promise<void>
  isSubmitting?: boolean
}

/**
 * What a release changes, or why it cannot happen, is what the reader is asked
 * to confirm. On a laptop it starts below the edge of the part that scrolls,
 * where nothing would say that it is there. Once, when it first appears: from
 * then on the reader decides what to look at.
 */
function bringIntoView(preview: HTMLDivElement | null): void {
  preview?.scrollIntoView({ block: 'nearest' })
}

export function TransitionDialog({
  isOpen,
  onClose,
  changeOrderId,
  changeOrderNumber,
  currentState,
  availableTransitions,
  allStates,
  initialTransitionId,
  onConfirm,
  isSubmitting = false,
}: TransitionDialogProps) {
  const { t } = useTranslation(transitionDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // The transition the user actually clicked. Every button used to open this
  // dialog with nothing chosen, so pressing "Approve" made you pick Approve
  // again from a list that also offered Cancel.
  const defaultTransitionId =
    initialTransitionId ??
    (availableTransitions.length === 1
      ? (availableTransitions[0]?.transition.id ?? null)
      : null)
  const [selectedTransitionId, setSelectedTransitionId] = useState<
    string | null
  >(defaultTransitionId)
  const [comments, setComments] = useState('')

  // Re-seed when the dialog opens or the clicked transition changes
  useEffect(() => {
    if (!isOpen) return
    setSelectedTransitionId(
      initialTransitionId ??
        (availableTransitions.length === 1
          ? (availableTransitions[0]?.transition.id ?? null)
          : null),
    )
  }, [isOpen, initialTransitionId, availableTransitions])

  const selectedTransition = availableTransitions.find(
    (transition) => transition.transition.id === selectedTransitionId,
  )

  const getTargetState = (toStateId: string) => {
    return allStates.find((s) => s.id === toStateId)
  }

  // Whether the selected transition releases. Keyed on `finalKind`, not on
  // `isFinal`: a cancellation is also final but merges nothing, and gating on
  // `isFinal` showed "N item(s) will be merged to main" with a list of revision
  // assignments to someone about to abandon the change order.
  const selectedTargetState = selectedTransition
    ? getTargetState(selectedTransition.transition.toStateId)
    : null
  const isReleaseTransition = selectedTargetState?.finalKind === 'release'
  const isCancelTransition = selectedTargetState?.finalKind === 'cancel'

  // Previewed only once a releasing transition is actually selected.
  const { data: releasePreview, isFetching: loadingPreview } = useQuery(
    changeOrderReleasePreviewQuery(changeOrderId, isReleaseTransition),
  )

  // A release the preview says cannot happen must not be offered. It used to
  // render the reasons in red and leave Confirm enabled, so the user pressed it
  // and got the same refusal back as an error.
  const releaseBlocked =
    isReleaseTransition && releasePreview?.canRelease === false

  const handleConfirm = async () => {
    if (!selectedTransition) return
    await onConfirm(
      selectedTransition.transition.toStateId,
      comments || undefined,
    )
  }

  const handleClose = () => {
    setSelectedTransitionId(defaultTransitionId)
    setComments('')
    onClose()
  }

  // Get color for state badge - using !important-style classes to override Badge defaults
  const getStateColor = (color?: string) => {
    const colorMap: Record<string, string> = {
      gray: 'bg-surface-strong border-border-strong [&]:text-fg',
      blue: 'bg-accent-soft border-accent [&]:text-accent-fg',
      green: 'bg-success-soft border-success-border [&]:text-success-fg',
      red: 'bg-danger-soft border-danger-border [&]:text-danger-fg',
      yellow: 'bg-warning-soft border-warning-border [&]:text-warning-fg',
      purple:
        'bg-purple-100 border-purple-400 dark:bg-purple-800 dark:border-purple-600 [&]:text-purple-900 dark:[&]:text-purple-100',
      orange: 'bg-warning-soft border-warning-border [&]:text-warning-fg',
    }
    return colorMap[color || 'gray'] || colorMap.gray
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent
        className={cn(
          // Only the middle scrolls: however much a release changes, the
          // buttons stay in the window
          'max-h-[85vh] grid-rows-[auto_1fr_auto] overflow-hidden',
          isReleaseTransition ? 'max-w-lg' : 'max-w-md',
        )}
      >
        <DialogHeader>
          <DialogTitle>{t('signOffWorkflow')}</DialogTitle>
          <DialogDescription>
            {t('transitionDescription', { number: changeOrderNumber })}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 overflow-y-auto py-4 space-y-4">
          {/* Current State */}
          <div>
            <label className="text-sm font-medium text-fg">
              {t('currentState')}
            </label>
            <div className="mt-1">
              <Badge
                className={cn('border', getStateColor(currentState.color))}
              >
                {currentState.name}
              </Badge>
            </div>
          </div>

          {/* Target State Selection */}
          <div>
            <label className="text-sm font-medium text-fg">
              {availableTransitions.length === 1
                ? t('targetState')
                : t('selectTargetState')}
            </label>
            <div className="mt-2 space-y-2">
              {availableTransitions.map((at) => {
                const targetState = getTargetState(at.transition.toStateId)
                const isSelected = selectedTransitionId === at.transition.id
                const canTransition = at.canTransition
                const failedGuards = at.guardResults.filter((g) => !g.passed)

                return (
                  <div key={at.transition.id}>
                    <button
                      type="button"
                      onClick={() =>
                        canTransition &&
                        setSelectedTransitionId(at.transition.id)
                      }
                      disabled={!canTransition || isSubmitting}
                      className={cn(
                        'w-full p-3 rounded-lg border-2 text-left transition-all relative',
                        isSelected
                          ? 'border-success bg-success/10 ring-2 ring-success/30 ring-offset-1 ring-offset-background'
                          : canTransition
                            ? 'border-border-strong hover:border-border-strong hover:bg-surface-muted'
                            : 'border-border bg-surface-muted opacity-60 cursor-not-allowed',
                      )}
                    >
                      {isSelected && (
                        <div className="absolute top-2 right-2 h-5 w-5 rounded-full bg-success flex items-center justify-center">
                          <Check className="h-3 w-3 text-white" />
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Badge
                          className={cn(
                            'border',
                            getStateColor(currentState.color),
                          )}
                        >
                          {currentState.name}
                        </Badge>
                        <ArrowRight className="h-4 w-4 text-fg-muted" />
                        <Badge
                          className={cn(
                            'border',
                            getStateColor(targetState?.color),
                          )}
                        >
                          {targetState?.name || at.transition.toStateId}
                        </Badge>
                      </div>
                      <div className="mt-1 text-sm font-medium text-fg">
                        {at.transition.name}
                      </div>
                      {at.transition.description && (
                        <div className="mt-0.5 text-xs text-fg-secondary">
                          {at.transition.description}
                        </div>
                      )}
                    </button>

                    {/* Show guard failures */}
                    {failedGuards.length > 0 && (
                      <div className="mt-1 ml-2 text-xs text-danger-fg">
                        {failedGuards.map((g, idx) => (
                          <div key={idx}>
                            {g.errorMessage ||
                              t('guardFailed', { name: g.guardName })}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Release Preview (shown when the transition releases) */}
          {isReleaseTransition && (
            <div className="rounded-lg border border-warning-border bg-warning-soft p-3">
              <div className="text-sm font-medium text-warning-fg mb-2">
                {t('releasePreview')}
              </div>
              {loadingPreview && !releasePreview ? (
                <div className="flex items-center gap-2 text-sm text-warning-fg">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('loadingPreview')}
                </div>
              ) : releasePreview ? (
                <div
                  ref={bringIntoView}
                  className="scroll-mt-10 space-y-2 text-sm"
                >
                  {releasePreview.hasRestricted && (
                    <div
                      className="text-xs text-warning-fg"
                      data-testid="release-restricted-notice"
                    >
                      Part of this lies in designs you cannot open and is not
                      shown here.
                    </div>
                  )}
                  {(releasePreview.validationIssues ?? []).length > 0 && (
                    <div className="space-y-1">
                      {(releasePreview.validationIssues ?? []).map(
                        (issue, idx) => (
                          <div
                            key={idx}
                            className={cn(
                              'text-xs',
                              releasePreview.canRelease
                                ? 'text-warning-fg'
                                : 'text-danger-fg',
                            )}
                          >
                            {issue}
                          </div>
                        ),
                      )}
                    </div>
                  )}
                  <div className="text-warning-fg">
                    {t('mergeToMain', {
                      designs: (releasePreview.designs ?? []).length,
                      items: releasePreview.totalItems,
                    })}
                  </div>
                  {(releasePreview.designs ?? []).map((design) => {
                    const items = inReadingOrder(design.items ?? [])
                    return (
                      <div
                        key={design.designId}
                        className="ml-2 text-xs text-warning-fg"
                      >
                        <span className="font-medium">{design.designName}</span>
                        {' — '}
                        {t('itemsCount', { count: items.length })}
                        {items.length > 0 && (
                          <span>
                            {t('revisionsPrefix')}
                            {items
                              .map(
                                (r) =>
                                  `${r.itemNumber} ${r.currentRevision}→${r.newRevision}`,
                              )
                              .join(', ')}
                          </span>
                        )}
                        <ReleaseLineChanges items={items} />
                        <ReleaseFieldChanges items={items} />
                      </div>
                    )
                  })}
                  {releasePreview.traceImpact &&
                    releasePreview.traceImpact.suspectAfterRelease > 0 && (
                      <TraceImpactSummary impact={releasePreview.traceImpact} />
                    )}
                </div>
              ) : (
                <div className="text-sm text-warning-fg">
                  {t('transitionWillMerge')}
                </div>
              )}
            </div>
          )}

          {/* Cancellation notice — merges nothing, consumes no revisions */}
          {isCancelTransition && (
            <div className="rounded-lg border border-danger-border bg-danger-soft p-3">
              <div className="text-sm font-medium text-danger-fg mb-1">
                {t('abandonTitle', { number: changeOrderNumber })}
              </div>
              <div className="text-sm text-danger-fg">
                {t('abandonDescription')}
              </div>
            </div>
          )}

          {/* Comments */}
          <div>
            <label className="text-sm font-medium text-fg">
              {t('commentsOptional')}
            </label>
            <Textarea
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder={t('commentsPlaceholder')}
              rows={3}
              className="mt-1"
              disabled={isSubmitting}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={handleClose}
            disabled={isSubmitting}
          >
            {tc('cancel')}
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={
              !selectedTransition?.canTransition ||
              isSubmitting ||
              loadingPreview ||
              releaseBlocked
            }
          >
            {isSubmitting ? t('processing') : t('confirmTransition')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
