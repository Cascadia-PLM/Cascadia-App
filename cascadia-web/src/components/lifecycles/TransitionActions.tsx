// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, ChevronRight, RotateCcw, Send, X } from 'lucide-react'
import { TransitionDialog } from './TransitionDialog'
import { transitionActions_i18n_namespace } from './TransitionActions.i18n'
import type { AvailableTransition } from '@cascadia/commons/lifecycles/types'
import { Button } from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useInvalidateResources } from '@/query'
import {
  changeOrderLifecycleQuery,
  changeOrderTransitionsQuery,
} from '@/query/options/lifecycles'
import { apiFetch } from '@/api/client'

interface TransitionResultResponse {
  data: {
    success: boolean
    fromState: string
    toState: string
    error?: string
  }
}

interface TransitionActionsProps {
  itemId: string
  itemNumber: string
  onTransitionComplete?: () => void
}

export function TransitionActions({
  itemId,
  itemNumber,
  onTransitionComplete,
}: TransitionActionsProps) {
  const { t } = useTranslation(transitionActions_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [pendingTransitionId, setPendingTransitionId] = useState<string | null>(
    null,
  )

  const { data: workflow, isLoading: isWorkflowLoading } = useQuery(
    changeOrderLifecycleQuery(itemId),
  )
  const workflowInstance = workflow?.instance ?? null
  const workflowDefinition = workflow?.definition ?? null

  const { data: transitions, isLoading: areTransitionsLoading } = useQuery(
    changeOrderTransitionsQuery(itemId, !!workflowInstance),
  )
  const availableTransitions = transitions ?? []

  const isLoading =
    isWorkflowLoading || (!!workflowInstance && areTransitionsLoading)

  const handleTransition = async (toStateId: string, comments?: string) => {
    setIsSubmitting(true)
    try {
      const data = await apiFetch<TransitionResultResponse>(
        `/api/v1/change-orders/${itemId}/workflow/transition`,
        {
          method: 'POST',
          body: JSON.stringify({ toStateId, comments }),
        },
      )

      if (data.data.success) {
        const targetState = workflowDefinition?.states.find(
          (s) => s.id === toStateId,
        )
        showSuccess(
          t('transitionSuccessTitle'),
          t('transitionSuccessMessage', {
            itemNumber,
            state: targetState?.name || toStateId,
          }),
        )
        setPendingTransitionId(null)
        // A transition can release the ECO, which rewrites revisions across
        // every affected item — the dependency graph fans this out.
        await invalidate('lifecycles')
        onTransitionComplete?.()
      } else {
        throw new Error(data.data.error || t('transitionFailed'))
      }
    } catch (error) {
      handleError(error, { title: t('transitionErrorTitle') })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Get current state from definition
  const currentState = workflowDefinition?.states.find(
    (s) => s.id === workflowInstance?.currentState,
  )

  // Filter to only transitions that can be executed
  const executableTransitions = availableTransitions.filter(
    (transition) => transition.canTransition,
  )

  // Don't render anything while loading
  if (isLoading) {
    return null
  }

  // Don't render if no workflow or no available transitions
  if (
    !workflowInstance ||
    !workflowDefinition ||
    executableTransitions.length === 0
  ) {
    // Check if there are transitions that failed guards - show them disabled
    if (availableTransitions.length > 0 && executableTransitions.length === 0) {
      return <div className="text-sm text-fg-muted">{t('noActionsGuards')}</div>
    }
    return null
  }

  // Button styling from what the transition *does*, not from substring-matching
  // its name. The dangerous version of this reflex — deciding release-vs-cancel
  // by sniffing the state name — was removed from the release path; `finalKind`
  // is the property that actually says which is which, and a transition named
  // "Accept" or "Abandon" got the wrong colour under the old test.
  const getTransitionButtonStyle = (transition: AvailableTransition) => {
    // Reached only after the early return above proved the definition loaded
    const targetState = workflowDefinition.states.find(
      (s) => s.id === transition.transition.toStateId,
    )

    // Releases — irreversible, and the one to draw the eye
    if (targetState?.finalKind === 'release') {
      return { className: 'bg-success hover:bg-success-hover', icon: Check }
    }

    // Cancels/rejects — destructive, also final
    if (targetState?.finalKind === 'cancel') {
      return { variant: 'destructive' as const, icon: X }
    }

    // Backward, into the workflow's initial state: rework
    if (targetState?.isInitial === true) {
      return { variant: 'outline' as const, icon: RotateCcw }
    }

    // Forward into review
    if (currentState?.isInitial === true) {
      return { className: 'bg-accent hover:bg-accent-hover', icon: Send }
    }

    return { className: 'bg-accent', icon: ChevronRight }
  }

  return (
    <>
      <div className="flex items-center gap-3">
        {executableTransitions.map((at) => {
          const style = getTransitionButtonStyle(at)
          const Icon = style.icon

          return (
            <Button
              key={at.transition.id}
              onClick={() => setPendingTransitionId(at.transition.id)}
              disabled={isSubmitting}
              variant={style.variant}
              className={style.className}
            >
              <Icon className="h-4 w-4 mr-2" />
              {at.transition.name}
            </Button>
          )
        })}
      </div>

      {currentState && (
        <TransitionDialog
          isOpen={pendingTransitionId !== null}
          onClose={() => setPendingTransitionId(null)}
          initialTransitionId={pendingTransitionId}
          changeOrderId={itemId}
          changeOrderNumber={itemNumber}
          currentState={currentState}
          availableTransitions={executableTransitions}
          allStates={workflowDefinition.states}
          onConfirm={handleTransition}
          isSubmitting={isSubmitting}
        />
      )}
    </>
  )
}
