// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { WorkOrderStatus } from '@/items/types/work-order'
import { Badge } from '@/components/ui'
import { cn } from '@/utils'

const statusConfig: Record<
  WorkOrderStatus,
  { className: string; label: string }
> = {
  'Not Started': {
    className: 'bg-surface-muted text-fg-secondary',
    label: 'Not Started',
  },
  'In Progress': {
    className: 'bg-accent-soft text-accent-fg',
    label: 'In Progress',
  },
  Complete: {
    className: 'bg-success-soft text-success-fg',
    label: 'Complete',
  },
  Cancelled: {
    className: 'bg-danger-soft text-danger-fg',
    label: 'Cancelled',
  },
}

export function WorkOrderStatusBadge({ status }: { status: WorkOrderStatus }) {
  // Custom lifecycles can name states this palette has never heard of —
  // render them plainly rather than crashing on the lookup
  const config = statusConfig[status] ?? { className: '', label: status }
  return (
    <Badge variant="secondary" className={cn('font-medium', config.className)}>
      {config.label}
    </Badge>
  )
}
