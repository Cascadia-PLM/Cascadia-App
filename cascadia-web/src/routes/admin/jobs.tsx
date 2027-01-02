// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Activity,
  Eye,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react'
import { adminJobs_i18n_namespace } from './jobs.i18n'
import type { DataGridColumn, Row } from '@/components/ui'
import type { JobSummary } from '@/query'
import type { JobPriority, JobStatus } from '@cascadia/commons/jobs/types-wire'
import { Badge, Button, DataGrid } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { jobDetailQuery, jobListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import i18n from '@/i18n/i18n'

const JOB_LIST_LIMIT = 500
const AUTO_REFRESH_MS = 5000

/**
 * How much of a payload or result the detail dialog prints. An import's
 * payload is its whole sheet; printed in full, one large import is a <pre>
 * the browser spends seconds laying out.
 */
const JSON_PREVIEW_CHARS = 20_000

function jsonPreview(value: unknown): string {
  const t = i18n.getFixedT(null, adminJobs_i18n_namespace)
  const text = JSON.stringify(value, null, 2)
  return text.length > JSON_PREVIEW_CHARS
    ? `${text.slice(0, JSON_PREVIEW_CHARS)}\n${t('moreCharacters', {
        count: (text.length - JSON_PREVIEW_CHARS).toLocaleString(),
      })}`
    : text
}

export const Route = createFileRoute('/admin/jobs')({
  component: JobsPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(jobListQuery(JOB_LIST_LIMIT)),
})

const statusVariants: Record<
  JobStatus,
  'default' | 'secondary' | 'success' | 'destructive' | 'warning' | 'outline'
> = {
  pending: 'secondary',
  queued: 'outline',
  running: 'warning',
  completed: 'success',
  failed: 'destructive',
  cancelled: 'secondary',
}

const priorityVariants: Record<
  JobPriority,
  'default' | 'secondary' | 'success' | 'destructive' | 'warning' | 'outline'
> = {
  low: 'secondary',
  normal: 'outline',
  high: 'warning',
  critical: 'destructive',
}

const logLevelColors: Record<string, string> = {
  debug: 'text-fg-subtle',
  info: 'text-accent-fg',
  warn: 'text-warning-fg',
  error: 'text-danger-fg',
}

function JobsPage() {
  const { t } = useTranslation(adminJobs_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()

  const statusLabel = (status: JobStatus): string => {
    switch (status) {
      case 'pending':
        return tc('pending')
      case 'queued':
        return t('statusQueued')
      case 'running':
        return t('statusRunning')
      case 'completed':
        return t('statusCompleted')
      case 'failed':
        return tc('failed')
      case 'cancelled':
        return tc('cancelled')
    }
  }

  const priorityLabel = (priority: JobPriority): string => {
    switch (priority) {
      case 'low':
        return tc('low')
      case 'normal':
        return t('priorityNormal')
      case 'high':
        return tc('high')
      case 'critical':
        return tc('critical')
    }
  }
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [selectedJob, setSelectedJob] = useState<JobSummary | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const {
    data: jobs = [],
    error,
    isFetching,
    refetch,
  } = useQuery({
    ...jobListQuery(JOB_LIST_LIMIT),
    refetchInterval: autoRefresh ? AUTO_REFRESH_MS : false,
  })

  const { data: detail, isPending: loadingLogs } = useQuery(
    jobDetailQuery(selectedJob?.id ?? '', selectedJob !== null),
  )
  const jobLogs = detail?.logs ?? []

  const handleRetry = async (job: JobSummary) => {
    setActionLoading(job.id)
    try {
      await apiFetch(`/api/v1/admin/jobs/${job.id}/retry`, { method: 'POST' })
      await invalidate('jobs')
    } catch (err) {
      alert(err instanceof Error ? err.message : t('failedToRetry'))
    } finally {
      setActionLoading(null)
    }
  }

  const handleCancel = async (job: JobSummary) => {
    if (!confirm(t('cancelConfirm'))) return

    setActionLoading(job.id)
    try {
      await apiFetch(`/api/v1/admin/jobs/${job.id}/cancel`, { method: 'POST' })
      await invalidate('jobs')
    } catch (err) {
      alert(err instanceof Error ? err.message : t('failedToCancel'))
    } finally {
      setActionLoading(null)
    }
  }

  const columns: Array<DataGridColumn<JobSummary>> = [
    {
      id: 'type',
      header: tc('type'),
      accessorKey: 'type',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('filterByType'),
      cell: ({ getValue }) => (
        <span className="font-mono text-sm text-fg-secondary">
          {getValue() as string}
        </span>
      ),
    },
    {
      id: 'status',
      header: tc('status'),
      accessorKey: 'status',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('pending'), value: 'pending' },
        { label: t('statusQueued'), value: 'queued' },
        { label: t('statusRunning'), value: 'running' },
        { label: t('statusCompleted'), value: 'completed' },
        { label: tc('failed'), value: 'failed' },
        { label: tc('cancelled'), value: 'cancelled' },
      ],
      cell: ({ getValue }) => {
        const status = getValue() as JobStatus
        return (
          <Badge variant={statusVariants[status]}>{statusLabel(status)}</Badge>
        )
      },
    },
    {
      id: 'priority',
      header: tc('priority'),
      accessorKey: 'priority',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('low'), value: 'low' },
        { label: t('priorityNormal'), value: 'normal' },
        { label: tc('high'), value: 'high' },
        { label: tc('critical'), value: 'critical' },
      ],
      cell: ({ getValue }) => {
        const priority = getValue() as JobPriority
        return (
          <Badge variant={priorityVariants[priority]}>
            {priorityLabel(priority)}
          </Badge>
        )
      },
    },
    {
      id: 'progress',
      header: t('progress'),
      accessorKey: 'progress',
      cell: ({ row }) => {
        const progress = row.original.progress
        const message = row.original.progressMessage
        const status = row.original.status

        if (status === 'completed') {
          return <span className="text-success-fg">100%</span>
        }
        if (status === 'failed' || status === 'cancelled') {
          return <span className="text-fg-subtle">-</span>
        }

        return (
          <div className="flex items-center gap-2">
            <div className="w-20 h-2 bg-surface-strong rounded-full overflow-hidden">
              <div
                className="h-full bg-accent transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className="text-xs text-fg-muted">{progress}%</span>
            {message && (
              <span
                className="text-xs text-fg-subtle truncate max-w-[100px]"
                title={message}
              >
                {message}
              </span>
            )}
          </div>
        )
      },
    },
    {
      id: 'attempts',
      header: tc('attempts'),
      accessorFn: (row) => `${row.attempts}/${row.maxAttempts}`,
      cell: ({ row }) => (
        <span className="text-sm text-fg-secondary">
          {row.original.attempts}/{row.original.maxAttempts}
        </span>
      ),
    },
    {
      id: 'createdAt',
      header: tc('created'),
      accessorKey: 'createdAt',
      enableSorting: true,
      cell: ({ getValue }) => {
        const date = getValue() as string
        return (
          <span className="text-sm text-fg-secondary">
            {new Date(date).toLocaleString()}
          </span>
        )
      },
    },
    {
      id: 'error',
      header: tc('error'),
      accessorKey: 'error',
      cell: ({ getValue }) => {
        const errorValue = getValue() as string | null
        if (!errorValue) return <span className="text-fg-subtle">-</span>
        return (
          <span
            className="text-xs text-danger-fg truncate max-w-[200px] block"
            title={errorValue}
          >
            {errorValue}
          </span>
        )
      },
    },
  ]

  const renderRowActions = useCallback(
    (row: Row<JobSummary>) => {
      const job = row.original
      const canRetry = job.status === 'failed'
      const canCancel = job.status === 'pending' || job.status === 'queued'
      const isLoading = actionLoading === job.id

      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              disabled={isLoading}
            >
              {isLoading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <MoreVertical className="h-4 w-4" />
              )}
              <span className="sr-only">{tc('openMenu')}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setSelectedJob(job)}>
              <Eye className="mr-2 h-4 w-4" />
              {tc('viewDetails')}
            </DropdownMenuItem>
            {canRetry && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => handleRetry(job)}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  {t('retryJob')}
                </DropdownMenuItem>
              </>
            )}
            {canCancel && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => handleCancel(job)}
                  className="text-danger-fg focus:text-danger-fg"
                >
                  <XCircle className="mr-2 h-4 w-4" />
                  {t('cancelJob')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
    [actionLoading],
  )

  // Calculate stats
  const stats = {
    total: jobs.length,
    pending: jobs.filter((j) => j.status === 'pending').length,
    queued: jobs.filter((j) => j.status === 'queued').length,
    running: jobs.filter((j) => j.status === 'running').length,
    completed: jobs.filter((j) => j.status === 'completed').length,
    failed: jobs.filter((j) => j.status === 'failed').length,
  }

  if (error) {
    return (
      <div className="min-h-screen bg-canvas p-6">
        <div className="flex items-center gap-2 mb-6">
          <Activity size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('backgroundJobs')}
          </h1>
        </div>
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          {error.message}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-canvas p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <Activity size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('backgroundJobs')}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => setAutoRefresh(!autoRefresh)}
            variant={autoRefresh ? 'default' : 'outline'}
            size="sm"
          >
            <RefreshCw
              className={`h-4 w-4 mr-2 ${autoRefresh ? 'animate-spin' : ''}`}
            />
            {autoRefresh ? t('autoRefreshOn') : t('autoRefreshOff')}
          </Button>
          <Button
            onClick={() => void refetch()}
            disabled={isFetching}
            variant="outline"
            size="sm"
          >
            <RefreshCw
              className={`h-4 w-4 mr-2 ${isFetching ? 'animate-spin' : ''}`}
            />
            {tc('refresh')}
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4 mb-6">
        <div className="bg-surface rounded-lg p-4 border border-border-strong">
          <div className="text-2xl font-bold text-fg-secondary">
            {stats.total}
          </div>
          <div className="text-sm text-fg-muted">{t('totalJobs')}</div>
        </div>
        <div className="bg-surface rounded-lg p-4 border border-border-strong">
          <div className="text-2xl font-bold text-fg-muted">
            {stats.pending}
          </div>
          <div className="text-sm text-fg-muted">{tc('pending')}</div>
        </div>
        <div className="bg-surface rounded-lg p-4 border border-border-strong">
          <div className="text-2xl font-bold text-accent-fg">
            {stats.queued}
          </div>
          <div className="text-sm text-fg-muted">{t('statusQueued')}</div>
        </div>
        <div className="bg-surface rounded-lg p-4 border border-border-strong">
          <div className="text-2xl font-bold text-warning-fg">
            {stats.running}
          </div>
          <div className="text-sm text-fg-muted">{t('statusRunning')}</div>
        </div>
        <div className="bg-surface rounded-lg p-4 border border-border-strong">
          <div className="text-2xl font-bold text-success-fg">
            {stats.completed}
          </div>
          <div className="text-sm text-fg-muted">{t('statusCompleted')}</div>
        </div>
        <div className="bg-surface rounded-lg p-4 border border-border-strong">
          <div className="text-2xl font-bold text-danger-fg">
            {stats.failed}
          </div>
          <div className="text-sm text-fg-muted">{tc('failed')}</div>
        </div>
      </div>

      {/* DataGrid */}
      <div className="bg-surface rounded-lg border border-border-strong p-6">
        <DataGrid
          data={jobs}
          columns={columns}
          getRowId={(row) => row.id}
          enableRowActions
          renderRowActions={renderRowActions}
          emptyMessage={isFetching ? t('loadingJobs') : t('noJobsFound')}
          emptyDescription={isFetching ? '' : t('noJobsDescription')}
          exportFilename="jobs"
        />
      </div>

      {/* Job Detail Dialog */}
      <Dialog open={!!selectedJob} onOpenChange={() => setSelectedJob(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              {t('jobDetails')}
            </DialogTitle>
          </DialogHeader>

          {selectedJob && (
            <div className="flex-1 overflow-y-auto space-y-6">
              {/* Job Info */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-sm text-fg-muted">{tc('type')}</div>
                  <div className="font-mono text-sm text-fg">
                    {selectedJob.type}
                  </div>
                </div>
                <div>
                  <div className="text-sm text-fg-muted">{tc('status')}</div>
                  <Badge variant={statusVariants[selectedJob.status]}>
                    {statusLabel(selectedJob.status)}
                  </Badge>
                </div>
                <div>
                  <div className="text-sm text-fg-muted">{tc('priority')}</div>
                  <Badge variant={priorityVariants[selectedJob.priority]}>
                    {priorityLabel(selectedJob.priority)}
                  </Badge>
                </div>
                <div>
                  <div className="text-sm text-fg-muted">{tc('attempts')}</div>
                  <div className="text-fg">
                    {selectedJob.attempts} / {selectedJob.maxAttempts}
                  </div>
                </div>
                <div>
                  <div className="text-sm text-fg-muted">{tc('created')}</div>
                  <div className="text-fg">
                    {new Date(selectedJob.createdAt).toLocaleString()}
                  </div>
                </div>
                {selectedJob.completedAt && (
                  <div>
                    <div className="text-sm text-fg-muted">
                      {t('completed')}
                    </div>
                    <div className="text-fg">
                      {new Date(selectedJob.completedAt).toLocaleString()}
                    </div>
                  </div>
                )}
              </div>

              {/* Error */}
              {selectedJob.error && (
                <div>
                  <div className="text-sm font-medium text-danger-fg mb-1">
                    {tc('error')}
                  </div>
                  <div className="bg-danger-soft border border-danger-border rounded p-3 text-sm text-danger-fg font-mono whitespace-pre-wrap">
                    {selectedJob.error}
                  </div>
                </div>
              )}

              {/* Payload — from the detail; the list row does not carry it */}
              {detail && (
                <div>
                  <div className="text-sm font-medium text-fg-secondary mb-1">
                    {t('payload')}
                  </div>
                  <pre className="bg-surface-muted border border-border-strong rounded p-3 text-xs text-fg-secondary overflow-x-auto max-h-48">
                    {jsonPreview(detail.job.payload)}
                  </pre>
                </div>
              )}

              {/* Result */}
              {detail?.job.result && (
                <div>
                  <div className="text-sm font-medium text-fg-secondary mb-1">
                    {t('result')}
                  </div>
                  <pre className="bg-surface-muted border border-border-strong rounded p-3 text-xs text-fg-secondary overflow-x-auto max-h-48">
                    {jsonPreview(detail.job.result)}
                  </pre>
                </div>
              )}

              {/* Logs */}
              <div>
                <div className="text-sm font-medium text-fg-secondary mb-1">
                  {t('logs')}
                </div>
                {loadingLogs ? (
                  <div className="text-sm text-fg-muted">
                    {t('loadingLogs')}
                  </div>
                ) : jobLogs.length === 0 ? (
                  <div className="text-sm text-fg-muted">
                    {t('noLogsRecorded')}
                  </div>
                ) : (
                  <div className="bg-surface-muted rounded p-3 text-xs font-mono max-h-48 overflow-y-auto space-y-1">
                    {jobLogs.map((log) => (
                      <div key={log.id} className="flex gap-2">
                        <span className="text-fg-muted shrink-0">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </span>
                        <span
                          className={`shrink-0 uppercase ${logLevelColors[log.level] || 'text-fg-subtle'}`}
                        >
                          [{log.level}]
                        </span>
                        <span className="text-fg-subtle">{log.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
