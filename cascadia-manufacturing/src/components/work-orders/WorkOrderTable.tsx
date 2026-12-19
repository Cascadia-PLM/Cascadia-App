// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { WorkOrderStatusBadge } from './WorkOrderStatusBadge'
import type { WorkOrder } from '@/items/types/work-order'
import type { DataGridColumn } from '@/components/ui'
import { Badge, Button, DataGrid } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'

interface WorkOrderTableProps {
  items: Array<WorkOrder>
  onView?: (workOrder: WorkOrder) => void
  onEdit?: (workOrder: WorkOrder) => void
  onDelete?: (workOrder: WorkOrder) => void
}

const priorityColors: Record<string, string> = {
  Low: 'bg-surface-muted text-fg-secondary',
  Normal: 'bg-accent-soft text-accent-fg',
  High: 'bg-warning-soft text-warning-fg',
  Urgent: 'bg-danger-soft text-danger-fg',
}

export function WorkOrderTable({
  items,
  onView,
  onEdit,
  onDelete,
}: WorkOrderTableProps) {
  const columns: Array<DataGridColumn<WorkOrder>> = [
    {
      id: 'workOrderNumber',
      header: 'WO Number',
      accessorKey: 'workOrderNumber',
      enableFiltering: true,
      cell: ({ row }) => (
        <Link
          to="/work-orders/$id"
          params={{ id: row.original.id }}
          className="font-medium text-accent-fg hover:text-accent-fg"
        >
          {row.original.workOrderNumber}
        </Link>
      ),
    },
    {
      id: 'part',
      header: 'Part',
      accessorFn: (row) =>
        row.part ? `${row.part.itemNumber} ${row.part.name || ''}` : '—',
      cell: ({ row }) =>
        row.original.part ? (
          <span className="text-sm">
            <span className="font-medium">{row.original.part.itemNumber}</span>
            {row.original.part.name && (
              <span className="text-fg-muted ml-1">
                {row.original.part.name}
              </span>
            )}
          </span>
        ) : (
          <span className="text-fg-subtle">—</span>
        ),
    },
    {
      id: 'quantity',
      header: 'Qty',
      accessorKey: 'quantity',
      cell: ({ row }) => (
        <span className="tabular-nums">
          {row.original.quantityCompleted}/{row.original.quantity}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      accessorKey: 'status',
      enableFiltering: true,
      cell: ({ row }) => <WorkOrderStatusBadge status={row.original.status} />,
    },
    {
      id: 'priority',
      header: 'Priority',
      accessorKey: 'priority',
      enableFiltering: true,
      cell: ({ row }) => {
        const priority = row.original.priority
        return (
          <Badge variant="secondary" className={priorityColors[priority] || ''}>
            {priority}
          </Badge>
        )
      },
    },
    {
      id: 'dueDate',
      header: 'Due Date',
      accessorKey: 'dueDate',
      enableSorting: true,
      cell: ({ row }) => {
        const due = row.original.dueDate
        if (!due) return <span className="text-fg-subtle">—</span>
        const d = new Date(due)
        const isOverdue =
          d < new Date() &&
          row.original.status !== 'Complete' &&
          row.original.status !== 'Cancelled'
        return (
          <span className={isOverdue ? 'text-danger-fg font-medium' : ''}>
            {d.toLocaleDateString()}
          </span>
        )
      },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button aria-label="More actions" variant="ghost" size="icon-sm">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onView?.(row.original)}>
              <Eye className="h-4 w-4 mr-2" />
              View
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onEdit?.(row.original)}>
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-danger-fg"
              onClick={() => onDelete?.(row.original)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]

  return (
    <DataGrid
      data={items}
      columns={columns}
      emptyMessage="No work orders found"
      enablePagination
      enableGlobalFilter
    />
  )
}
