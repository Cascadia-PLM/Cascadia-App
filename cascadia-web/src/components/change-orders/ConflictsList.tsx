// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  GitMerge,
  Info,
  RotateCcw,
  Users,
  X,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { MergeConflictDialog } from './MergeConflictDialog'
import { formatConflictName } from './conflict-name'
import { conflictsList_i18n_namespace } from './ConflictsList.i18n'
import type {
  ExtendedMergeConflict,
  ResolvedConflict,
} from './MergeConflictDialog'
import type {
  ConflictDetectionResult,
  FieldConflict,
} from '@cascadia/commons/services/types/conflicts'
import type { EnrichedItemConflict } from '@cascadia/commons/services/types/conflict-review'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useInvalidateResources, useResourceMutation } from '@/query/hooks'
import { changeOrderConflictsQuery } from '@/query/options/change-orders'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

interface EnrichedConflictDetectionResult extends Omit<
  ConflictDetectionResult,
  'conflicts'
> {
  conflicts: Array<EnrichedItemConflict>
  summary: ConflictDetectionResult['summary'] & {
    reviewedWarnings: number
    unreviewedWarnings: number
  }
  /**
   * The list leaves out what lies in designs the reader may not open. The
   * counts do not.
   */
  hasRestricted?: boolean
}

interface ConflictsListProps {
  ecoId: string
  ecoNumber?: string
  onResolve?: () => void
}

// Helper to format values for display
function formatValue(
  value: unknown,
  labels: { empty: string; yes: string; no: string },
): string {
  if (value === null || value === undefined) return labels.empty
  if (typeof value === 'boolean') return value ? labels.yes : labels.no
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

// Conflict type icons
function getConflictIcon(conflictType: string, severity: string) {
  switch (conflictType) {
    case 'cross_eco':
      return <Users className="h-5 w-5 text-warning-fg" />
    case 'field_conflict':
    case 'concurrent_modification':
      if (severity === 'error') {
        return <AlertCircle className="h-5 w-5 text-danger-fg" />
      }
      return <AlertTriangle className="h-5 w-5 text-warning-fg" />
    case 'checkout':
      return <AlertCircle className="h-5 w-5 text-danger-fg" />
    default:
      return <Info className="h-5 w-5 text-accent-fg" />
  }
}

// Field conflicts display component
function FieldConflictsTable({
  conflicts,
}: {
  conflicts: Array<FieldConflict>
}) {
  const { t } = useTranslation(conflictsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const valueLabels = {
    empty: t('emptyValue'),
    yes: tc('yes'),
    no: tc('no'),
  }
  if (conflicts.length === 0) return null

  return (
    <div className="mt-3 border rounded-lg overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('field')}</TableHead>
            <TableHead>{t('base')}</TableHead>
            <TableHead>{t('ours')}</TableHead>
            <TableHead>{t('theirs')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {conflicts.map((fc, idx) => (
            <TableRow key={idx}>
              <TableCell className="font-medium">
                {formatConflictName(fc.fieldPath || fc.fieldName)}
              </TableCell>
              <TableCell className="text-fg-muted">
                {formatValue(fc.baseValue, valueLabels)}
              </TableCell>
              <TableCell className="text-accent-fg">
                {formatValue(fc.ourValue, valueLabels)}
              </TableCell>
              <TableCell className="text-warning-fg">
                {formatValue(fc.theirValue, valueLabels)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

// Individual conflict card
function ConflictCard({
  conflict,
  ecoId: changeOrderId,
  onResolve,
}: {
  conflict: EnrichedItemConflict
  ecoId: string
  onResolve?: () => void
}) {
  const { t } = useTranslation(conflictsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // Determine if reviewed and valid upfront for initial collapse state
  const isReviewedAndValid = conflict.isReviewed && !conflict.needsReReview

  // Card is collapsed by default for reviewed conflicts
  const [collapsed, setCollapsed] = useState(isReviewedAndValid)
  const [fieldExpanded, setFieldExpanded] = useState(false)
  const [resolving, setResolving] = useState(false)
  const { alert } = useAlertDialog()
  const [markingReviewed, setMarkingReviewed] = useState(false)

  // A rebase, not the pull endpoint: a pull takes every field from main, so the
  // changes this change order made to other fields were lost with it.
  const handlePullFromMain = async () => {
    if (!conflict.theirItemId || !conflict.ourBranchItemId) return

    setResolving(true)
    try {
      await apiFetch(
        `/api/v1/branch-items/${conflict.ourBranchItemId}/rebase`,
        {
          method: 'POST',
          body: JSON.stringify({
            newBaseItemId: conflict.theirItemId,
          }),
        },
      )

      onResolve?.()
    } catch (error) {
      alert({
        title: t('couldNotPull'),
        description:
          error instanceof Error ? error.message : t('pleaseTryAgain'),
      })
    } finally {
      setResolving(false)
    }
  }

  const handleMarkReviewed = async () => {
    setMarkingReviewed(true)
    try {
      await apiFetch(
        `/api/v1/change-orders/${changeOrderId}/conflict-reviews`,
        {
          method: 'POST',
          body: JSON.stringify({
            itemMasterId: conflict.itemMasterId,
            conflictType: conflict.conflictType,
            theirEcoId: conflict.theirEcoId || null,
          }),
        },
      )
      onResolve?.()
    } catch {
      // Failed silently
    } finally {
      setMarkingReviewed(false)
    }
  }

  const handleUnmarkReviewed = async () => {
    if (!conflict.review?.id) return

    setMarkingReviewed(true)
    try {
      await apiFetch(
        `/api/v1/change-orders/${changeOrderId}/conflict-reviews?reviewId=${conflict.review.id}`,
        {
          method: 'DELETE',
        },
      )
      onResolve?.()
    } catch {
      // Failed silently
    } finally {
      setMarkingReviewed(false)
    }
  }

  // Determine card styling based on review status
  const cardClassName =
    conflict.severity === 'error'
      ? 'border-danger-border'
      : isReviewedAndValid
        ? 'border-border-strong opacity-75'
        : ''

  return (
    <Card className={cardClassName}>
      <CardHeader
        className={`pb-2 cursor-pointer select-none ${collapsed ? 'pb-4' : ''}`}
        onClick={() => setCollapsed(!collapsed)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {collapsed ? (
              <ChevronDown className="h-4 w-4 text-fg-subtle" />
            ) : (
              <ChevronUp className="h-4 w-4 text-fg-subtle" />
            )}
            {getConflictIcon(conflict.conflictType, conflict.severity)}
            <div>
              <CardTitle className="text-base">{conflict.itemNumber}</CardTitle>
              <p className="text-sm text-fg-muted">{conflict.itemName}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant={
                conflict.severity === 'error' ? 'destructive' : 'warning'
              }
            >
              {conflict.conflictType.replace(/_/g, ' ')}
            </Badge>
            {conflict.severity === 'error' && (
              <Badge variant="outline" className="border-danger text-danger-fg">
                {t('blocking')}
              </Badge>
            )}
            {/* Review status badges */}
            {isReviewedAndValid && (
              <Badge
                variant="outline"
                className="border-success text-success-fg"
              >
                <CheckCircle2 className="h-3 w-3 mr-1" />
                {t('reviewed')}
              </Badge>
            )}
            {conflict.needsReReview && (
              <Badge
                variant="outline"
                className="border-warning text-warning-fg"
              >
                <RotateCcw className="h-3 w-3 mr-1" />
                {t('needsReReview')}
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      {!collapsed && (
        <CardContent>
          <p className="text-sm text-fg-secondary mb-3">
            {conflict.resolutionNotes}
          </p>

          {/* Reviewer info for reviewed conflicts. Acknowledgements accumulate,
              so earlier reviewers' notes stay readable under the current one. */}
          {conflict.isReviewed && conflict.review && (
            <div className="text-xs text-fg-muted mb-3 space-y-1">
              <p>
                {t('reviewedBy', {
                  name: conflict.review.reviewerName || tc('unknown'),
                  date: new Date(
                    conflict.review.reviewedAt,
                  ).toLocaleDateString(),
                })}
                {conflict.review.notes && (
                  <span className="italic"> - "{conflict.review.notes}"</span>
                )}
              </p>
              {conflict.reviewHistory?.slice(1).map((review) => (
                <p key={review.id} className="opacity-75">
                  {t('previouslyReviewedBy', {
                    name: review.reviewerName || tc('unknown'),
                    date: new Date(review.reviewedAt).toLocaleDateString(),
                  })}
                  {review.notes && (
                    <span className="italic"> - "{review.notes}"</span>
                  )}
                </p>
              ))}
            </div>
          )}

          {/* Version comparison */}
          <div className="grid grid-cols-3 gap-4 text-sm mb-3 bg-surface-muted rounded-lg p-3">
            {conflict.baseRevision && (
              <div>
                <p className="text-fg-muted text-xs uppercase">{t('base')}</p>
                <p className="font-medium">
                  {tc('revisionWithValue', { revision: conflict.baseRevision })}
                </p>
              </div>
            )}
            <div>
              <p className="text-fg-muted text-xs uppercase">
                {t('oursBranch', { branch: conflict.ourBranchName })}
              </p>
              <p className="font-medium text-accent-fg">
                {tc('revisionWithValue', { revision: conflict.ourRevision })}
              </p>
            </div>
            {conflict.theirRevision && (
              <div>
                <p className="text-fg-muted text-xs uppercase">
                  {/* A theirs revision always belongs to main or another ECO, both of which name the branch. */}
                  {t('theirsBranch', { branch: conflict.theirBranchName! })}
                </p>
                <p className="font-medium text-warning-fg">
                  {tc('revisionWithValue', {
                    revision: conflict.theirRevision,
                  })}
                </p>
              </div>
            )}
          </div>

          {/* Field conflicts expand/collapse */}
          {conflict.fieldConflicts.length > 0 && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setFieldExpanded(!fieldExpanded)
                }}
                className="flex items-center gap-1 text-sm text-accent-fg hover:underline"
              >
                {fieldExpanded ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
                {t('fieldConflictCount', {
                  count: conflict.fieldConflicts.length,
                })}
              </button>

              {fieldExpanded && (
                <FieldConflictsTable conflicts={conflict.fieldConflicts} />
              )}
            </>
          )}

          {/* Actions */}
          <div className="flex gap-2 mt-4" onClick={(e) => e.stopPropagation()}>
            {conflict.suggestedResolution === 'rebase' &&
              conflict.theirItemId &&
              conflict.ourBranchItemId && (
                <Button
                  size="sm"
                  onClick={handlePullFromMain}
                  disabled={resolving}
                >
                  <GitMerge className="h-4 w-4 mr-1" />
                  {resolving ? t('pulling') : t('pullFromMain')}
                </Button>
              )}
            {conflict.theirEcoNumber && conflict.theirEcoId && (
              <Link
                to="/change-orders/$id"
                params={{ id: conflict.theirEcoId }}
              >
                <Button size="sm" variant="outline">
                  <ExternalLink className="h-4 w-4 mr-1" />
                  {t('viewEco', { number: conflict.theirEcoNumber })}
                </Button>
              </Link>
            )}
            {/* Mark as Reviewed button for warning conflicts */}
            {conflict.severity === 'warning' && !isReviewedAndValid && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleMarkReviewed}
                disabled={markingReviewed}
              >
                <Eye className="h-4 w-4 mr-1" />
                {markingReviewed ? t('marking') : t('markAsReviewed')}
              </Button>
            )}
            {/* Unmark reviewed button */}
            {isReviewedAndValid && conflict.review?.id && (
              <Button
                size="sm"
                variant="ghost"
                onClick={handleUnmarkReviewed}
                disabled={markingReviewed}
                className="text-fg-muted hover:text-fg-secondary"
              >
                <X className="h-4 w-4 mr-1" />
                {markingReviewed ? t('removing') : t('removeReview')}
              </Button>
            )}
          </div>
        </CardContent>
      )}
    </Card>
  )
}

export function ConflictsList({
  ecoId: changeOrderId,
  ecoNumber: changeOrderNumber,
  onResolve,
}: ConflictsListProps) {
  const { t } = useTranslation(conflictsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [dialogOpen, setDialogOpen] = useState(false)
  const { alert } = useAlertDialog()

  const invalidate = useInvalidateResources()
  const {
    data: result,
    isPending: loading,
    isError,
    refetch: checkConflicts,
  } = useQuery(
    changeOrderConflictsQuery<EnrichedConflictDetectionResult>(changeOrderId),
  )
  const error = isError ? t('failedCheckConflicts') : null

  // Transform EnrichedItemConflict to ExtendedMergeConflict for the dialog
  const transformToMergeConflict = (
    conflict: EnrichedItemConflict,
  ): ExtendedMergeConflict => ({
    itemId: conflict.itemMasterId, // API expects itemMasterId
    itemNumber: conflict.itemNumber,
    reason:
      conflict.resolutionNotes ||
      t('conflictDetected', {
        type: conflict.conflictType.replace(/_/g, ' '),
      }),
    mainVersion: conflict.theirRevision,
    branchBase: conflict.baseRevision,
    conflictType: conflict.conflictType as
      | 'checkout'
      | 'concurrent_modification'
      | 'no_changes'
      | 'branch_not_found',
    fieldConflicts: conflict.fieldConflicts,
    settledBy: conflict.settledBy,
  })

  const handleResolve = async () => {
    await invalidate('change-orders')
    onResolve?.()
  }

  const resolveConflicts = useResourceMutation({
    mutationFn: (resolutions: Array<ResolvedConflict>) =>
      apiFetch<{
        data: {
          results: Array<{ itemId: string; success: boolean; error?: string }>
        }
      }>(`/api/v1/change-orders/${changeOrderId}/resolve-conflicts`, {
        method: 'POST',
        body: JSON.stringify({
          resolutions: resolutions.map((r) => ({
            itemId: r.itemId,
            resolution: r.resolution,
            fieldResolutions: r.fieldResolutions,
          })),
        }),
      }),
    invalidates: ['change-orders'],
    onSuccess: ({ data }, resolutions) => {
      setDialogOpen(false)
      // Each item settles or fails by itself, and settling only some is an
      // ordinary answer. The others are still in the way of the release.
      const failed = data.results.filter((outcome) => !outcome.success)
      if (failed.length > 0) {
        alert({
          title: 'Some Conflicts Were Not Resolved',
          description: failed
            .map(({ itemId, error: reason }) => {
              const { itemNumber = itemId } =
                resolutions.find((r) => r.itemId === itemId) ?? {}
              return `${itemNumber}: ${reason ?? 'Please try again.'}`
            })
            .join('; '),
        })
      }
      onResolve?.()
    },
    // The dialog stays open, with the answers still in it
    onError: (err) =>
      alert({
        title: 'Could Not Resolve Conflicts',
        description: err.message || 'Please try again.',
      }),
  })

  // Get blocking conflicts that can be resolved via the dialog
  const blockingConflicts =
    result?.conflicts.filter(
      (c) =>
        c.severity === 'error' &&
        (c.conflictType === 'concurrent_modification' ||
          c.conflictType === 'field_conflict'),
    ) ?? []

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-accent" />
        <span className="ml-3 text-fg-muted">{t('checkingConflicts')}</span>
      </div>
    )
  }

  if (error) {
    return (
      <Card className="border-danger-border">
        <CardContent className="py-4">
          <div className="flex items-center gap-2 text-danger-fg">
            <AlertCircle className="h-5 w-5" />
            {error}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void checkConflicts()}
          >
            {tc('retry')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (!result || !result.hasConflicts) {
    return (
      <Card className="border-success-border bg-success-soft">
        <CardContent className="py-6">
          <div className="flex items-center gap-3 text-success-fg">
            <Info className="h-6 w-6" />
            <div>
              <p className="font-medium">{t('noConflicts')}</p>
              <p className="text-sm text-success-fg/80">
                {t('readyToRelease')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Summary */}
      <Card
        className={
          result.hasBlockingConflicts
            ? 'border-danger-border bg-danger-soft'
            : 'border-warning-border bg-warning-soft'
        }
      >
        <CardContent className="py-4">
          <div className="flex items-center gap-4">
            {result.hasBlockingConflicts ? (
              <AlertCircle className="h-6 w-6 text-danger-fg" />
            ) : (
              <AlertTriangle className="h-6 w-6 text-warning-fg" />
            )}
            <div className="flex-1">
              <p className="font-medium">
                {t('conflictCount', { count: result.summary.total })}
              </p>
              <p className="text-sm text-fg-secondary">
                {result.summary.errors > 0 &&
                  t('blockingCount', { count: result.summary.errors })}
                {result.summary.errors > 0 &&
                  result.summary.warnings > 0 &&
                  ', '}
                {result.summary.warnings > 0 && (
                  <>
                    {t('warningCount', { count: result.summary.warnings })}
                    {result.summary.reviewedWarnings > 0 && (
                      <span className="text-success-fg">
                        {' '}
                        {t('reviewedCount', {
                          count: result.summary.reviewedWarnings,
                        })}
                      </span>
                    )}
                  </>
                )}
              </p>
            </div>
            {result.hasBlockingConflicts && blockingConflicts.length > 0 && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setDialogOpen(true)}
              >
                {t('resolveBeforeReleasing')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {result.hasRestricted && (
        <p
          className="text-sm text-warning-fg"
          data-testid="conflicts-restricted-notice"
        >
          Part of this change order lies in designs you cannot open. Conflicts
          there are counted, and not listed.
        </p>
      )}

      {/* Conflicts List */}
      <div className="space-y-3">
        {result.conflicts.map((conflict, index) => (
          <ConflictCard
            key={index}
            conflict={conflict}
            ecoId={changeOrderId}
            onResolve={handleResolve}
          />
        ))}
      </div>

      {/* Refresh button */}
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void checkConflicts()}
        >
          {tc('refresh')}
        </Button>
      </div>

      {/* Merge Conflict Resolution Dialog */}
      {dialogOpen && (
        <MergeConflictDialog
          onClose={() => setDialogOpen(false)}
          conflicts={blockingConflicts.map(transformToMergeConflict)}
          changeOrderNumber={changeOrderNumber || t('thisChangeOrder')}
          onResolve={resolveConflicts.mutate}
          isResolving={resolveConflicts.isPending}
        />
      )}
    </div>
  )
}
