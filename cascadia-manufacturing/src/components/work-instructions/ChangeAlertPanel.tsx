// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, CheckCheck, Clock, X } from 'lucide-react'
import type { WorkInstructionChangeAlert } from '@/items/types/work-instruction'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { cn } from '@/utils'
import { apiFetch } from '@/api/client'
import { useInvalidateResources } from '@/query'
import { workInstructionAlertsQuery } from '@/query/manufacturing-queries'

interface ChangeAlertPanelProps {
  workInstructionId: string
  onError?: (error: Error) => void
  onSuccess?: (message: string) => void
}

export function ChangeAlertPanel({
  workInstructionId,
  onError,
  onSuccess,
}: ChangeAlertPanelProps) {
  const [filter, setFilter] = useState<string | null>(null)
  const invalidate = useInvalidateResources()

  const { data, isPending: loading } = useQuery(
    workInstructionAlertsQuery<WorkInstructionChangeAlert>(
      workInstructionId,
      filter ?? undefined,
    ),
  )
  const alerts = data?.alerts ?? []
  const counts = data?.counts ?? { pending: 0, total: 0 }

  const handleAction = async (
    alertId: string,
    action: 'acknowledge' | 'dismiss',
  ) => {
    try {
      await apiFetch(`/api/v1/work-instructions/${workInstructionId}/alerts`, {
        method: 'PUT',
        body: JSON.stringify({ alertId, action }),
      })
      // Refreshes this list and the tab badge together — both hang off the
      // work instruction.
      await invalidate('work-instructions')
      onSuccess?.(
        `Alert ${action === 'acknowledge' ? 'acknowledged' : 'dismissed'}`,
      )
    } catch (error) {
      onError?.(error as Error)
    }
  }

  const handleBulkAcknowledge = async () => {
    try {
      const result = await apiFetch<{ data?: { acknowledged?: number } }>(
        `/api/v1/work-instructions/${workInstructionId}/alerts`,
        { method: 'POST' },
      )
      await invalidate('work-instructions')
      const acknowledged = result.data?.acknowledged ?? 0
      onSuccess?.(
        `${acknowledged} alert${acknowledged !== 1 ? 's' : ''} acknowledged`,
      )
    } catch (error) {
      onError?.(error as Error)
    }
  }

  const getChangeTypeLabel = (type: string) => {
    switch (type) {
      case 'part_modified':
        return 'Part Modified'
      case 'part_obsoleted':
        return 'Part Obsoleted'
      case 'parametric_stale':
        return 'Parametric Stale'
      default:
        return type
    }
  }

  const getChangeTypeBadge = (type: string) => {
    switch (type) {
      case 'part_modified':
        return 'warning' as const
      case 'part_obsoleted':
        return 'destructive' as const
      case 'parametric_stale':
        return 'secondary' as const
      default:
        return 'default' as const
    }
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return <Clock className="h-4 w-4 text-warning-fg" />
      case 'acknowledged':
        return <Check className="h-4 w-4 text-success-fg" />
      case 'dismissed':
        return <X className="h-4 w-4 text-fg-subtle" />
      default:
        return null
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning-fg" />
              Change Alerts
              {counts.pending > 0 && (
                <Badge variant="warning">{counts.pending} pending</Badge>
              )}
            </CardTitle>
            <CardDescription>
              Notifications when linked parts are modified by ECOs
            </CardDescription>
          </div>
          {counts.pending > 0 && (
            <Button variant="outline" size="sm" onClick={handleBulkAcknowledge}>
              <CheckCheck className="h-4 w-4 mr-2" />
              Acknowledge All
            </Button>
          )}
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 mt-4">
          {[null, 'pending', 'acknowledged', 'dismissed'].map((f) => (
            <button
              key={f || 'all'}
              className={cn(
                'text-xs px-3 py-1 rounded-full transition-colors',
                filter === f
                  ? 'bg-accent-soft text-accent-fg'
                  : 'bg-surface-muted text-fg-secondary hover:bg-surface-strong',
              )}
              onClick={() => setFilter(f)}
            >
              {f ? f.charAt(0).toUpperCase() + f.slice(1) : 'All'}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-fg-muted text-center py-4">Loading alerts...</p>
        ) : alerts.length === 0 ? (
          <p className="text-fg-muted text-center py-8">
            {filter
              ? `No ${filter} alerts.`
              : 'No change alerts for this work instruction.'}
          </p>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className={cn(
                  'flex items-start gap-3 p-3 rounded-lg border',
                  alert.status === 'pending'
                    ? 'bg-warning-soft border-warning-border'
                    : 'bg-surface border-border',
                )}
              >
                {getStatusIcon(alert.status)}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant={getChangeTypeBadge(alert.changeType)}>
                      {getChangeTypeLabel(alert.changeType)}
                    </Badge>
                    {alert.part && (
                      <span className="text-sm font-medium text-fg">
                        {alert.part.itemNumber}
                      </span>
                    )}
                    {alert.part?.name && (
                      <span className="text-sm text-fg-muted truncate">
                        {alert.part.name}
                      </span>
                    )}
                  </div>
                  {alert.changedFields && alert.changedFields.length > 0 && (
                    <p className="text-xs text-fg-muted mb-1">
                      Changed: {alert.changedFields.join(', ')}
                    </p>
                  )}
                  {alert.eco && (
                    <p className="text-xs text-fg-subtle">
                      ECO: {alert.eco.itemNumber}
                      {alert.eco.name ? ` - ${alert.eco.name}` : ''}
                    </p>
                  )}
                  {alert.createdAt && (
                    <p className="text-xs text-fg-subtle mt-1">
                      {new Date(alert.createdAt).toLocaleString()}
                    </p>
                  )}
                </div>
                {alert.status === 'pending' && (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-success-fg hover:text-success-fg"
                      onClick={() => handleAction(alert.id, 'acknowledge')}
                    >
                      <Check className="h-3 w-3 mr-1" />
                      Ack
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-fg-subtle hover:text-fg-secondary"
                      onClick={() => handleAction(alert.id, 'dismiss')}
                    >
                      <X className="h-3 w-3 mr-1" />
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
