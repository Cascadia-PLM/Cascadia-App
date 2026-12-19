// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import type { DataGridColumn } from '@/components/ui'
import type { InstructionExecution } from '@/items/types/work-order'
import { Badge, DataGrid } from '@/components/ui'
import { cn } from '@/utils'

interface ExecutionHistoryTableProps {
  executions: Array<InstructionExecution>
  /** Owning work order — review links are scoped to it. */
  workOrderId: string
}

const inProgressStatus = {
  className: 'bg-warning-soft text-warning-fg',
  label: 'In Progress',
}

const statusConfig: Record<string, { className: string; label: string }> = {
  'In Progress': inProgressStatus,
  Complete: {
    className: 'bg-success-soft text-success-fg',
    label: 'Complete',
  },
  Incomplete: {
    className: 'bg-danger-soft text-danger-fg',
    label: 'Incomplete',
  },
  'Pending Approval': {
    className: 'bg-warning-soft text-warning-fg',
    label: 'Pending Approval',
  },
  Approved: {
    className: 'bg-success-soft text-success-fg',
    label: 'Approved',
  },
  Rejected: {
    className: 'bg-danger-soft text-danger-fg',
    label: 'Rejected',
  },
}

function formatDuration(seconds?: number | null): string {
  if (!seconds) return '—'
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const secs = seconds % 60
  if (minutes < 60) return `${minutes}m ${secs}s`
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return `${hours}h ${mins}m`
}

export function ExecutionHistoryTable({
  executions,
  workOrderId,
}: ExecutionHistoryTableProps) {
  const columns: Array<DataGridColumn<InstructionExecution>> = [
    {
      id: 'instruction',
      header: 'Instruction',
      accessorFn: (row) => row.instruction?.title || '—',
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.instruction?.title || '—'}
        </span>
      ),
    },
    {
      id: 'executor',
      header: 'Executor',
      accessorFn: (row) => row.executor?.name || row.executor?.email || '—',
      cell: ({ row }) => (
        <span>
          {row.original.executor?.name || row.original.executor?.email || '—'}
        </span>
      ),
    },
    {
      id: 'unit',
      header: 'Unit',
      accessorFn: (row) => row.unitLabel || '—',
      cell: ({ row }) =>
        row.original.unitLabel ? (
          <span className="font-mono text-sm">{row.original.unitLabel}</span>
        ) : (
          <span className="text-fg-subtle">—</span>
        ),
    },
    {
      id: 'status',
      header: 'Status',
      accessorKey: 'status',
      enableFiltering: true,
      cell: ({ row }) => {
        const config = statusConfig[row.original.status] ?? inProgressStatus
        return (
          <Badge
            variant="secondary"
            className={cn('font-medium', config.className)}
          >
            {config.label}
          </Badge>
        )
      },
    },
    {
      id: 'startedAt',
      header: 'Started',
      accessorKey: 'startedAt',
      enableSorting: true,
      cell: ({ row }) => (
        <span className="text-sm">
          {new Date(row.original.startedAt).toLocaleString()}
        </span>
      ),
    },
    {
      id: 'duration',
      header: 'Duration',
      accessorKey: 'duration',
      cell: ({ row }) => (
        <span className="tabular-nums">
          {formatDuration(row.original.duration)}
        </span>
      ),
    },
    {
      id: 'dataFields',
      header: 'Data Fields',
      accessorFn: (row) => Object.keys(row.stepData).length,
      cell: ({ row }) => {
        const count = Object.keys(row.original.stepData).length
        return count > 0 ? (
          <span className="text-sm font-medium text-success-fg">
            {count} captured
          </span>
        ) : (
          <span className="text-fg-subtle">—</span>
        )
      },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex gap-2">
          <Link
            to="/work-orders/$id/executions/$executionId"
            params={{
              id: workOrderId,
              executionId: row.original.id,
            }}
            className="text-sm text-accent-fg hover:text-accent-fg font-medium"
          >
            {row.original.status === 'Pending Approval' ? 'Review' : 'View'}
          </Link>
        </div>
      ),
    },
  ]

  return (
    <DataGrid
      data={executions}
      columns={columns}
      emptyMessage="No executions found"
      enablePagination
    />
  )
}
