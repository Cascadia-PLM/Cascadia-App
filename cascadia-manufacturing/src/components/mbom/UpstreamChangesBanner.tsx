// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  RefreshCw,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import type { UpstreamChange } from '@/query/manufacturing-queries'
import { Button } from '@/components/ui/Button'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useResourceMutation } from '@/query'
import { upstreamChangesQuery } from '@/query/manufacturing-queries'
import { cn } from '@/utils'

interface UpstreamChangesBannerProps {
  designId: string
}

/**
 * What a "Dismiss All" sweep actually managed to do.
 *
 * There is no bulk review endpoint, so the sweep is a sequence of independent
 * writes and stopping half way through leaves a real partial state on the
 * server. The outcome carries the count so the UI can say which it was
 * instead of reporting a flat success or a flat failure.
 */
interface DismissOutcome {
  /** Rows deferred before the sweep stopped. */
  dismissed: number
  /** Rows that were pending when it started. */
  total: number
  /** The error that stopped the sweep, or `null` if it got through them all. */
  failure: unknown
}

export function UpstreamChangesBanner({
  designId,
}: UpstreamChangesBannerProps) {
  const [expanded, setExpanded] = useState(false)
  const { handleError } = useErrorHandler()

  const {
    data: changes = [],
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery(upstreamChangesQuery(designId))

  /**
   * Review every pending change as `defer`.
   *
   * `defer` rather than `reject` because dismissing the banner is a statement
   * about this reviewer's attention, not a verdict on the change. Either way
   * the row leaves the pending list for good — `getPendingUpstreamChanges`
   * filters `status = 'pending'` and nothing re-pends a reviewed row — so the
   * two differ only in the label the audit trail keeps.
   *
   * The loop deliberately does not rethrow. Throwing would skip invalidation,
   * leaving the banner showing rows that are already deferred on the server;
   * returning the partial count instead lets `useResourceMutation` invalidate
   * first and then report honestly from `onSuccess`.
   */
  const dismissAll = useResourceMutation<
    DismissOutcome,
    Error,
    Array<UpstreamChange>
  >({
    mutationFn: async (pending) => {
      let dismissed = 0

      for (const change of pending) {
        try {
          await apiFetch(
            `/api/v1/mbom/${designId}/upstream-changes/${change.id}/review`,
            { method: 'POST', body: JSON.stringify({ action: 'defer' }) },
          )
          dismissed += 1
        } catch (error) {
          return { dismissed, total: pending.length, failure: error }
        }
      }

      return { dismissed, total: pending.length, failure: null }
    },
    invalidates: ['mbom'],
    onSuccess: (outcome) => {
      if (outcome.failure === null) {
        return
      }

      handleError(outcome.failure, {
        title:
          outcome.dismissed === 0
            ? 'Could not dismiss upstream changes'
            : `Dismissed ${outcome.dismissed} of ${outcome.total} upstream changes`,
      })
    },
  })

  // Nothing to advise about while the first read is in flight.
  if (isPending) {
    return null
  }

  // A failed read used to render as `null` — the same thing shown when there
  // is genuinely nothing to review, so a broken detector was indistinguishable
  // from good news. Say which it is.
  if (isError) {
    return (
      <div className="mb-6 px-4 py-3 flex items-center gap-3 bg-warning-soft border border-warning-border rounded-lg">
        <AlertTriangle className="h-5 w-5 shrink-0 text-warning-fg" />
        <p className="text-sm text-warning-fg">
          Could not check for upstream engineering changes. This MBOM may have
          changes awaiting review that are not shown here.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="ml-auto shrink-0 border-warning-border text-warning-fg hover:bg-warning-soft"
        >
          <RefreshCw
            className={cn('h-4 w-4 mr-1', isFetching && 'animate-spin')}
          />
          Retry
        </Button>
      </div>
    )
  }

  if (changes.length === 0) {
    return null
  }

  // Count total changed items
  const totalChangedItems = changes.reduce(
    (sum, change) => sum + change.changedItems.length,
    0,
  )

  return (
    <div className="mb-6 bg-warning-soft border border-warning-border rounded-lg">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-warning-fg" />
          <div>
            <h3 className="font-medium text-warning-fg">
              Upstream Engineering Changes Detected
            </h3>
            <p className="text-sm text-warning-fg">
              {totalChangedItems} item{totalChangedItems !== 1 ? 's' : ''}{' '}
              changed in {changes.length} source design
              {changes.length !== 1 ? 's' : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExpanded(!expanded)}
            className="border-warning-border text-warning-fg hover:bg-warning-soft"
          >
            {expanded ? (
              <ChevronDown className="h-4 w-4 mr-1" />
            ) : (
              <ChevronRight className="h-4 w-4 mr-1" />
            )}
            {expanded ? 'Hide Details' : 'Review Changes'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="border-warning-border text-warning-fg hover:bg-warning-soft"
          >
            <RefreshCw
              className={cn('h-4 w-4', isFetching && 'animate-spin')}
            />
          </Button>
        </div>
      </div>

      {/* Expanded Details */}
      {expanded && (
        <div className="border-t border-warning-border px-4 py-3 space-y-4">
          {changes.map((change) => (
            <div key={change.id} className="space-y-2">
              {/* Source Design Info */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-fg">
                    {change.sourceDesignCode}
                  </span>
                  <span className="text-sm text-fg-muted">
                    {change.sourceDesignName}
                  </span>
                  {change.sourceEcoNumber && (
                    <span className="text-xs bg-warning-border text-warning-fg px-2 py-0.5 rounded">
                      via {change.sourceEcoNumber}
                    </span>
                  )}
                </div>
                <Link
                  to="/designs/$id"
                  params={{ id: change.sourceDesignId }}
                  className="text-sm text-accent-fg hover:underline flex items-center gap-1"
                >
                  View Source <ExternalLink className="h-3 w-3" />
                </Link>
              </div>

              {/* Changed Items Table */}
              <div className="bg-surface rounded border border-warning-border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-surface-muted">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium text-fg-secondary">
                        Item Number
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-fg-secondary">
                        Name
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-fg-secondary">
                        Type
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-fg-secondary">
                        Change
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-fg-secondary">
                        Revision
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {change.changedItems.map((item) => (
                      <tr key={item.masterId}>
                        <td className="px-3 py-2 font-medium text-fg">
                          {item.itemNumber}
                        </td>
                        <td className="px-3 py-2 text-fg-secondary">
                          {item.name || '-'}
                        </td>
                        <td className="px-3 py-2 text-fg-secondary">
                          {item.itemType}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`
                              px-2 py-0.5 rounded text-xs font-medium
                              ${
                                item.changeType === 'added'
                                  ? 'bg-success-soft text-success-fg'
                                  : item.changeType === 'deleted'
                                    ? 'bg-danger-soft text-danger-fg'
                                    : 'bg-warning-soft text-warning-fg'
                              }
                            `}
                          >
                            {item.changeType}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-fg-secondary">
                          {item.previousRevision} → {item.newRevision}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {/* Actions */}
          <div className="flex items-center gap-3 pt-2 border-t border-warning-border">
            <p className="text-sm text-warning-fg">
              Dismissing records these changes as reviewed and clears the
              banner. It does not update the MBOM.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => dismissAll.mutate(changes)}
              disabled={dismissAll.isPending}
              className="ml-auto shrink-0 border-warning-border"
            >
              {dismissAll.isPending ? 'Dismissing…' : 'Dismiss All'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
