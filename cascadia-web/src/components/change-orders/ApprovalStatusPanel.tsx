// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  User,
  Users,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ApprovalDialog } from './ApprovalDialog'
import { approvalStatusPanel_i18n_namespace } from './ApprovalStatusPanel.i18n'
import type {
  ApprovalStatus,
  CanApproveResult,
} from '@cascadia/commons/lifecycles/types'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui'
import { changeOrderApprovalsQuery, useInvalidateResources } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ApprovalStatusPanelProps {
  changeOrderId: string
  /** Shown in the signature attestation, e.g. "ECO-000123". */
  changeOrderNumber?: string
}

export function ApprovalStatusPanel({
  changeOrderId,
  changeOrderNumber,
}: ApprovalStatusPanelProps) {
  const { t } = useTranslation(approvalStatusPanel_i18n_namespace)
  const invalidate = useInvalidateResources()
  const { data, isLoading } = useQuery(changeOrderApprovalsQuery(changeOrderId))
  // `null` means untouched, so the current state stays open by default.
  const [openedStates, setOpenedStates] = useState<Set<string> | null>(null)
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false)
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null)

  const currentState = data?.currentState
  const defaultOpen = (): Set<string> =>
    new Set(currentState ? [currentState] : [])
  const expandedStates = openedStates ?? defaultOpen()

  const toggleState = (stateId: string) => {
    setOpenedStates((prev) => {
      const next = new Set(prev ?? defaultOpen())
      if (next.has(stateId)) {
        next.delete(stateId)
      } else {
        next.add(stateId)
      }
      return next
    })
  }

  const handleApprovalSubmitted = async () => {
    await invalidate('lifecycles')
  }

  const openApprovalDialog = (stateId: string) => {
    setSelectedStateId(stateId)
    setApprovalDialogOpen(true)
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="flex items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
            <span className="text-fg-muted">{t('loadingApprovals')}</span>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (!data) {
    return (
      <Card>
        <CardContent className="py-8">
          <p className="text-center text-fg-muted">{t('noApprovalInfo')}</p>
        </CardContent>
      </Card>
    )
  }

  // Get states in order (we'll use the order from the approvals object)
  const states = Object.values(data.approvals)

  // Separate current, completed, and upcoming states
  const currentStateIndex = states.findIndex(
    (s) => s.stateId === data.currentState,
  )

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t('approvals')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {states.length === 0 ? (
            <p className="text-sm text-fg-muted italic">
              {t('noRequirements')}
            </p>
          ) : (
            states.map((state, index) => {
              const isCurrentState = state.stateId === data.currentState
              const isCompleted = index < currentStateIndex
              const isUpcoming = index > currentStateIndex
              const isExpanded = expandedStates.has(state.stateId)
              const hasApprovers =
                state.requiredApprovers.length > 0 ||
                state.optionalApprovers.length > 0

              return (
                <StateApprovalSection
                  key={state.stateId}
                  state={state}
                  isCurrentState={isCurrentState}
                  isCompleted={isCompleted}
                  isUpcoming={isUpcoming}
                  isExpanded={isExpanded}
                  hasApprovers={hasApprovers}
                  canApprove={isCurrentState ? data.canApprove : null}
                  onToggle={() => toggleState(state.stateId)}
                  onApprove={() => openApprovalDialog(state.stateId)}
                />
              )
            })
          )}
        </CardContent>
      </Card>

      {selectedStateId && (
        <ApprovalDialog
          open={approvalDialogOpen}
          onOpenChange={setApprovalDialogOpen}
          changeOrderId={changeOrderId}
          stateId={selectedStateId}
          canApprove={data.canApprove}
          onApprovalSubmitted={handleApprovalSubmitted}
          changeOrderNumber={changeOrderNumber}
        />
      )}
    </>
  )
}

interface StateApprovalSectionProps {
  state: ApprovalStatus
  isCurrentState: boolean
  isCompleted: boolean
  isUpcoming: boolean
  isExpanded: boolean
  hasApprovers: boolean
  canApprove: CanApproveResult | null
  onToggle: () => void
  onApprove: () => void
}

function StateApprovalSection({
  state,
  isCurrentState,
  isCompleted,
  isUpcoming,
  isExpanded,
  hasApprovers,
  canApprove,
  onToggle,
  onApprove,
}: StateApprovalSectionProps) {
  const { t } = useTranslation(approvalStatusPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  return (
    <Collapsible open={isExpanded} onOpenChange={onToggle}>
      <div
        className={`rounded-lg border ${
          isCurrentState
            ? 'border-accent bg-accent-soft'
            : isCompleted
              ? 'border-success-border bg-success-soft'
              : 'border-border-strong bg-surface-muted'
        }`}
      >
        <CollapsibleTrigger asChild>
          <button className="w-full px-4 py-3 flex items-center justify-between hover:opacity-80 transition-opacity">
            <div className="flex items-center gap-3">
              {isExpanded ? (
                <ChevronDown className="h-4 w-4 text-fg-muted" />
              ) : (
                <ChevronRight className="h-4 w-4 text-fg-muted" />
              )}
              <span className="font-medium text-fg">{state.stateName}</span>
              {isCurrentState && (
                <Badge variant="default" className="text-xs">
                  {tc('current')}
                </Badge>
              )}
              {isCompleted && (
                <Badge variant="success" className="text-xs">
                  {t('completed')}
                </Badge>
              )}
              {isUpcoming && (
                <Badge variant="secondary" className="text-xs">
                  {t('upcoming')}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              {hasApprovers && (
                <span className="text-sm text-fg-muted">
                  {t('requiredProgress', {
                    approved: state.approvedCount,
                    required: state.requiredCount,
                  })}
                </span>
              )}
              {state.isComplete && hasApprovers && (
                <Check className="h-4 w-4 text-success-fg" />
              )}
            </div>
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="px-4 pb-4 pt-1 space-y-3">
            {!hasApprovers ? (
              <p className="text-sm text-fg-muted italic">
                {t('noApproversConfigured')}
              </p>
            ) : (
              <>
                {/* Required Approvers */}
                {state.requiredApprovers.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-medium text-fg-muted uppercase tracking-wide">
                      {t('requiredApprovals')}
                    </h4>
                    {state.requiredApprovers.map((approver, idx) => (
                      <ApproverRow key={idx} approver={approver} />
                    ))}
                  </div>
                )}

                {/* Optional Approvers */}
                {state.optionalApprovers.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-medium text-fg-muted uppercase tracking-wide">
                      {t('optionalApprovals')}
                    </h4>
                    {state.optionalApprovers.map((approver, idx) => (
                      <ApproverRow key={idx} approver={approver} />
                    ))}
                  </div>
                )}

                {/* Approve Button */}
                {isCurrentState && canApprove?.canApprove && (
                  <div className="pt-2 border-t border-border-strong">
                    <Button size="sm" onClick={onApprove}>
                      <Check className="h-4 w-4 mr-2" />
                      {t('submitApproval')}
                    </Button>
                  </div>
                )}

                {/* Already voted message */}
                {isCurrentState && canApprove?.alreadyVoted && (
                  <div className="pt-2 border-t border-border-strong">
                    <p className="text-sm text-fg-muted">
                      {t('alreadyVoted')}{' '}
                      <Badge
                        variant={
                          canApprove.existingVote === 'approved'
                            ? 'success'
                            : 'destructive'
                        }
                      >
                        {canApprove.existingVote === 'approved'
                          ? t('voteApproved')
                          : t('voteRejected')}
                      </Badge>
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

interface ApproverRowProps {
  approver: {
    approverType: 'user' | 'role'
    approverId: string
    approverName: string
    isRequired: boolean
    vote?: 'approved' | 'rejected' | null
    votedBy?: { id: string; name: string }
    votedAt?: Date
    comments?: string
  }
}

function ApproverRow({ approver }: ApproverRowProps) {
  const { t } = useTranslation(approvalStatusPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const hasVoted = approver.vote !== null && approver.vote !== undefined

  return (
    <div className="flex items-start gap-3 p-2 rounded-md bg-surface">
      <div className="flex-shrink-0 mt-0.5">
        {hasVoted ? (
          approver.vote === 'approved' ? (
            <div className="w-5 h-5 rounded-full bg-success-soft flex items-center justify-center">
              <Check className="h-3 w-3 text-success-fg" />
            </div>
          ) : (
            <div className="w-5 h-5 rounded-full bg-danger-soft flex items-center justify-center">
              <X className="h-3 w-3 text-danger-fg" />
            </div>
          )
        ) : (
          <div className="w-5 h-5 rounded-full bg-surface-muted flex items-center justify-center">
            <Clock className="h-3 w-3 text-fg-subtle" />
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          {approver.approverType === 'role' ? (
            <Users className="h-3.5 w-3.5 text-fg-subtle flex-shrink-0" />
          ) : (
            <User className="h-3.5 w-3.5 text-fg-subtle flex-shrink-0" />
          )}
          <span className="text-sm font-medium text-fg truncate">
            {approver.approverName}
          </span>
          <span className="text-xs text-fg-muted">
            ({approver.approverType === 'role' ? tc('role') : tc('user')})
          </span>
        </div>

        {hasVoted && approver.votedBy && (
          <div className="mt-1 text-xs text-fg-muted">
            {approver.vote === 'approved'
              ? approver.votedAt
                ? t('votedApproved', {
                    name: approver.votedBy.name,
                    date: new Date(approver.votedAt).toLocaleDateString(),
                  })
                : t('votedApprovedNoDate', { name: approver.votedBy.name })
              : approver.votedAt
                ? t('votedRejected', {
                    name: approver.votedBy.name,
                    date: new Date(approver.votedAt).toLocaleDateString(),
                  })
                : t('votedRejectedNoDate', { name: approver.votedBy.name })}
          </div>
        )}

        {approver.comments && (
          <p className="mt-1 text-xs text-fg-secondary italic">
            "{approver.comments}"
          </p>
        )}

        {!hasVoted && (
          <span className="text-xs text-fg-subtle">{t('pending')}</span>
        )}
      </div>
    </div>
  )
}
