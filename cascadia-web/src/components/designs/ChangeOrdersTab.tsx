// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Ban,
  Check,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react'
import type { VersionContext } from '@/hooks/useVersionContext'
import { Button, Card, CardContent } from '@/components/ui'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { designChangeOrdersQuery } from '@/query'
import { StateBadge } from '@/components/items/StateBadge'
import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'

interface ChangeOrdersTabProps {
  designId: string
  versionContext: VersionContext
  isHistoricalView: boolean
  onCreateChangeOrder?: () => void
}

export function ChangeOrdersTab({
  designId,
  isHistoricalView,
  onCreateChangeOrder: onCreateChangeOrder,
}: ChangeOrdersTabProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all')

  const {
    data: changeOrders = [],
    isPending: loading,
    error: loadError,
  } = useQuery(designChangeOrdersQuery(designId))
  const error = loadError ? 'Failed to load change orders.' : null

  // Filter ECOs by status
  const filteredChangeOrders = useMemo(() => {
    if (statusFilter === 'all') return changeOrders
    return changeOrders.filter(
      (changeOrder) => changeOrder.state === statusFilter,
    )
  }, [changeOrders, statusFilter])

  // Every change-order state renders from the CO workflow's own definition:
  // the badge takes the configured name and colour (StateBadge), and the
  // icon keys on the state's flags — never on what it is called.
  const { data: coLifecycle } = useLifecyclePhases('ChangeOrder')
  const stateFlags = (state: string) =>
    coLifecycle?.states.find((st) => st.id === state || st.name === state)

  const getStatusIcon = (state: string) => {
    const flags = stateFlags(state)
    if (flags?.isFinal) {
      if (flags.finalKind === 'release') {
        return <Check className="h-4 w-4 text-success-fg" />
      }
      return <Ban className="h-4 w-4 text-fg-subtle" />
    }
    if (flags?.isInitial) {
      return <RefreshCw className="h-4 w-4 text-fg-subtle" />
    }
    return <Search className="h-4 w-4 text-warning-fg" />
  }

  // Get time since
  const getTimeSince = (dateStr: string) => {
    const date = new Date(dateStr)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

    if (diffDays === 0) return 'Today'
    if (diffDays === 1) return 'Yesterday'
    if (diffDays < 7) return `${diffDays} days ago`
    if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`
    return date.toLocaleDateString()
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm text-fg-muted">Status:</span>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Status" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {(coLifecycle?.states ?? []).map((state) => (
                <SelectItem key={state.id} value={state.id}>
                  {state.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {onCreateChangeOrder && (
          <Button onClick={onCreateChangeOrder} disabled={isHistoricalView}>
            <Plus className="h-4 w-4 mr-2" />
            New ECO
          </Button>
        )}
      </div>

      {/* Error message */}
      {error && (
        <Card className="border-warning-border bg-warning-soft">
          <CardContent className="py-4">
            <p className="text-warning-fg">{error}</p>
            <p className="text-sm text-warning-fg mt-1">
              This feature requires the ECOs API endpoint to be implemented.
            </p>
          </CardContent>
        </Card>
      )}

      {/* ECO Cards */}
      {filteredChangeOrders.length > 0 ? (
        <div className="space-y-4">
          {filteredChangeOrders.map((changeOrder) => (
            <Card
              key={changeOrder.id}
              className="hover:border-border-strong transition-colors"
            >
              <CardContent className="py-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-4">
                    {/* Status Icon */}
                    <div className="mt-1 p-2 rounded-full bg-surface-muted">
                      {getStatusIcon(changeOrder.state)}
                    </div>

                    {/* Content */}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-lg text-fg">
                          {changeOrder.itemNumber}
                        </span>
                        <StateBadge
                          itemType="ChangeOrder"
                          state={changeOrder.state}
                        />
                      </div>
                      <p className="text-fg-secondary mt-1">
                        {changeOrder.reasonForChange ||
                          changeOrder.name ||
                          'No description'}
                      </p>
                      <div className="flex items-center gap-4 mt-2 text-sm text-fg-muted">
                        <span>{changeOrder.itemCount} items</span>
                        <span>{changeOrder.owner.name}</span>
                        <span>
                          {changeOrder.releasedAt
                            ? `Released ${getTimeSince(changeOrder.releasedAt)}`
                            : `Started ${getTimeSince(changeOrder.createdAt)}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  {}
                  <Link to={`/change-orders/${changeOrder.id}` as any}>
                    <Button variant="outline" size="sm">
                      <ExternalLink className="h-3 w-3 mr-1" />
                      View ECO
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        !error && (
          <Card>
            <CardContent className="py-8">
              <div className="text-center text-fg-muted">
                {changeOrders.length === 0
                  ? 'No change orders found for this design.'
                  : 'No change orders match the selected filter.'}
              </div>
            </CardContent>
          </Card>
        )
      )}
    </div>
  )
}
