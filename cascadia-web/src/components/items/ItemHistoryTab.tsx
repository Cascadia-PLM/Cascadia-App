// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Eye,
  GitCommit,
  Info,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { itemHistoryTab_i18n_namespace } from './ItemHistoryTab.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { i18n } from '@/i18n'
import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { designBranchesQuery, itemHistoryQuery } from '@/query'
import { SourceChangesList } from '@/components/software/SourceChangesList'
import { formatAttributeValue } from '@/components/items/AttributesEditor'

interface FieldChange {
  fieldName: string
  fieldPath?: string
  oldValue: unknown
  newValue: unknown
  fieldCategory: 'core' | 'type' | 'attribute' | 'relationship' | 'source'
}

interface HistoryEntry {
  commit: {
    id: string
    message: string
    createdAt: string
    createdBy: string
    itemsAdded: number
    itemsChanged: number
    itemsDeleted: number
  }
  item: {
    id: string
    itemNumber: string
    revision: string
    name: string | null
  }
  changeType: 'added' | 'modified' | 'deleted'
  previousItem: {
    id: string
    itemNumber: string
    revision: string
  } | null
  author?: {
    id: string
    name: string
  }
  fieldChanges?: Array<FieldChange>
}

interface ItemHistoryTabProps {
  itemId: string
  designId: string | null
  versionContext: VersionContext
  onViewHistoricalState?: (context: VersionContext) => void
  /** Item type for phase resolution (e.g., 'Part', 'Document') */
  itemType?: string
}

// Helper to format field names for display
function formatFieldName(fieldName: string): string {
  return fieldName
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (str) => str.toUpperCase())
    .trim()
}

// Helper to format field values for display
function formatValue(value: unknown): string {
  const t = i18n.getFixedT(null, itemHistoryTab_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)
  if (value === null || value === undefined) return t('emptyValue')
  if (typeof value === 'boolean') return value ? tc('yes') : tc('no')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

// Helper to format a relationship change value in human-readable form
function formatRelationshipValue(value: unknown): string | null {
  const t = i18n.getFixedT(null, itemHistoryTab_i18n_namespace)
  if (value === null || value === undefined) return null
  if (typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (!v.targetItemNumber) return null

  const parts: Array<string> = [String(v.targetItemNumber)]
  if (v.quantity != null) parts.push(`${t('qty')}: ${v.quantity}`)
  if (v.findNumber != null) parts.push(`${t('findHash')}: ${v.findNumber}`)
  if (v.referenceDesignator != null)
    parts.push(`${t('ref')}: ${v.referenceDesignator}`)
  return parts.join(', ')
}

// Render a single relationship field change with a human-readable description
function RelationshipChange({ change }: { change: FieldChange }) {
  const t = i18n.getFixedT(null, itemHistoryTab_i18n_namespace)
  const fieldName = change.fieldName

  // Determine the action type from the fieldName pattern
  if (fieldName.endsWith('_added')) {
    const label = formatRelationshipValue(change.newValue)
    return (
      <div className="flex items-start gap-2 text-sm">
        <span className="text-success-fg">
          {t('addedAction')}{' '}
          <span className="font-medium">
            {label || formatValue(change.newValue)}
          </span>
        </span>
      </div>
    )
  }

  if (fieldName.endsWith('_removed')) {
    const label = formatRelationshipValue(change.oldValue)
    return (
      <div className="flex items-start gap-2 text-sm">
        <span className="text-danger-fg">
          {t('removedAction')}{' '}
          <span className="font-medium">
            {label || formatValue(change.oldValue)}
          </span>
        </span>
      </div>
    )
  }

  if (fieldName.endsWith('_changed')) {
    // Property update (quantity, ref designator, find number, custom
    // attributes changed)
    const oldVal = change.oldValue as Record<string, unknown> | null
    const newVal = change.newValue as Record<string, unknown> | null
    const targetLabel =
      newVal?.targetItemNumber || oldVal?.targetItemNumber || t('item')

    // Find the specific property that changed
    const changedProps: Array<string> = []
    if (oldVal && newVal) {
      for (const key of ['quantity', 'referenceDesignator', 'findNumber']) {
        if (key in oldVal || key in newVal) {
          const o = oldVal[key]
          const n = newVal[key]
          if (String(o) !== String(n)) {
            const label =
              key === 'referenceDesignator'
                ? t('refDesignator')
                : key === 'findNumber'
                  ? t('findHash')
                  : key
            changedProps.push(
              `${label}: ${o ?? t('emptyValue')} → ${n ?? t('emptyValue')}`,
            )
          }
        }
      }
      // The line's custom attributes (`bom_metadata_changed`), one entry per
      // key that moved.
      if ('metadata' in oldVal || 'metadata' in newVal) {
        const oldMeta = (oldVal.metadata ?? {}) as Record<string, unknown>
        const newMeta = (newVal.metadata ?? {}) as Record<string, unknown>
        const keys = new Set([...Object.keys(oldMeta), ...Object.keys(newMeta)])
        for (const key of keys) {
          const o = formatAttributeValue(oldMeta[key]) || t('emptyValue')
          const n = formatAttributeValue(newMeta[key]) || t('emptyValue')
          if (o !== n) changedProps.push(`${key}: ${o} → ${n}`)
        }
      }
    }

    return (
      <div className="flex items-start gap-2 text-sm">
        <span className="text-accent-fg">
          ✎ <span className="font-medium">{String(targetLabel)}</span>
          {changedProps.length > 0 ? ` — ${changedProps.join('; ')}` : ''}
        </span>
      </div>
    )
  }

  // Fallback: generic old → new display
  return (
    <div className="flex items-start gap-2 text-sm">
      <span className="font-medium text-fg-secondary min-w-[120px]">
        {formatFieldName(change.fieldPath || change.fieldName)}:
      </span>
      <span className="text-danger-fg line-through">
        {formatValue(change.oldValue)}
      </span>
      <span className="text-fg-subtle">→</span>
      <span className="text-success-fg">{formatValue(change.newValue)}</span>
    </div>
  )
}

// Field changes display component
function FieldChangesList({
  changes,
  itemId,
}: {
  changes: Array<FieldChange>
  itemId: string
}) {
  if (changes.length === 0) return null

  // Group by category
  const grouped = changes.reduce(
    (acc, change) => {
      const category: string = change.fieldCategory
      ;(acc[category] ??= []).push(change)
      return acc
    },
    {} as Record<string, Array<FieldChange>>,
  )

  const t = i18n.getFixedT(null, itemHistoryTab_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)
  const categoryLabels: Record<string, string> = {
    core: t('coreFields'),
    type: t('typeSpecificFields'),
    attribute: tc('customAttributes'),
    relationship: tc('relationships'),
    source: t('sourceFiles'),
  }

  return (
    <div className="mt-3 pt-3 border-t border-border-strong space-y-3">
      {Object.entries(grouped).map(([category, categoryChanges]) => (
        <div key={category}>
          <div className="text-xs font-medium text-fg-muted mb-1">
            {categoryLabels[category] || category}
          </div>
          <div className="space-y-1">
            {category === 'source' ? (
              <SourceChangesList itemId={itemId} changes={categoryChanges} />
            ) : category === 'relationship' ? (
              categoryChanges.map((change, idx) => (
                <RelationshipChange key={idx} change={change} />
              ))
            ) : (
              categoryChanges.map((change, idx) => (
                <div key={idx} className="flex items-start gap-2 text-sm">
                  <span className="font-medium text-fg-secondary min-w-[120px]">
                    {formatFieldName(change.fieldPath || change.fieldName)}:
                  </span>
                  <span className="text-danger-fg line-through">
                    {formatValue(change.oldValue)}
                  </span>
                  <span className="text-fg-subtle">→</span>
                  <span className="text-success-fg">
                    {formatValue(change.newValue)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

export function ItemHistoryTab({
  itemId,
  designId,
  versionContext,
  onViewHistoricalState,
  itemType,
}: ItemHistoryTabProps) {
  const { t } = useTranslation(itemHistoryTab_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { resolvePhase } = useLifecyclePhases(itemType)
  const [expandedCommits, setExpandedCommits] = useState<Set<string>>(new Set())

  // The main context filters history to the design's main branch, whose id has
  // to be resolved first; every other context names its own commit, tag, or
  // branch. This is the same `designs/:id/branches` cache entry the branch
  // pickers read, so the id is usually already there.
  const needsMainBranch = versionContext.type === 'main'
  const { data: branches = [], isPending: resolvingMainBranch } = useQuery(
    designBranchesQuery<{ id: string; branchType: string }>(
      designId ?? '',
      true,
      needsMainBranch,
    ),
  )
  const mainBranchId = branches.find((b) => b.branchType === 'main')?.id

  const historyParams = new URLSearchParams()
  if (versionContext.type === 'commit' && versionContext.commitId) {
    historyParams.set('commitId', versionContext.commitId)
  } else if (versionContext.type === 'tag' && versionContext.tagId) {
    historyParams.set('tagId', versionContext.tagId)
  } else if (versionContext.type === 'branch' && versionContext.branchId) {
    historyParams.set('branchId', versionContext.branchId)
  } else if (mainBranchId) {
    historyParams.set('branchId', mainBranchId)
  }

  // Held back until the main branch id is known, so the filtered history is
  // the first thing fetched rather than a correction to an unfiltered one. A
  // failed branch lookup stops pending and falls through unfiltered, as before.
  const pendingMainBranch = needsMainBranch && resolvingMainBranch
  const {
    data: history,
    isPending: loadingHistory,
    error: loadError,
  } = useQuery(
    itemHistoryQuery<{ history: Array<HistoryEntry> }>(
      itemId,
      historyParams.toString(),
      Boolean(designId) && !pendingMainBranch,
    ),
  )

  const entries = history?.history ?? []
  const loading = Boolean(designId) && (pendingMainBranch || loadingHistory)
  const error = loadError ? t('loadFailed') : null

  // Toggle expanded state for a commit
  const toggleExpanded = (commitId: string) => {
    setExpandedCommits((prev) => {
      const next = new Set(prev)
      if (next.has(commitId)) {
        next.delete(commitId)
      } else {
        next.add(commitId)
      }
      return next
    })
  }

  // Get change type icon
  const getChangeIcon = (changeType: 'added' | 'modified' | 'deleted') => {
    switch (changeType) {
      case 'added':
        return <Plus className="h-4 w-4 text-success-fg" />
      case 'modified':
        return <Pencil className="h-4 w-4 text-accent-fg" />
      case 'deleted':
        return <Trash2 className="h-4 w-4 text-danger-fg" />
    }
  }

  // Get change type badge
  const getChangeBadge = (changeType: 'added' | 'modified' | 'deleted') => {
    switch (changeType) {
      case 'added':
        return <Badge variant="success">{t('added')}</Badge>
      case 'modified':
        return <Badge variant="default">{t('modified')}</Badge>
      case 'deleted':
        return <Badge variant="destructive">{tc('deleted')}</Badge>
    }
  }

  // Handle view at commit
  const handleViewAtCommit = (commitId: string) => {
    if (onViewHistoricalState) {
      onViewHistoricalState({
        type: 'commit',
        commitId,
      })
    }
  }

  // No design assigned
  if (!designId) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="text-center space-y-3">
            <Info className="h-12 w-12 mx-auto text-fg-subtle" />
            <h3 className="text-lg font-medium text-fg">
              {t('noHistoryTitle')}
            </h3>
            <p className="text-sm text-fg-secondary max-w-md mx-auto">
              {t('noHistoryDescription')}
            </p>
          </div>
        </CardContent>
      </Card>
    )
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
      {/* Error message */}
      {error && (
        <Card className="border-warning-border bg-warning-soft">
          <CardContent className="py-4">
            <p className="text-warning-fg">{error}</p>
          </CardContent>
        </Card>
      )}

      {/* Timeline */}
      <Card>
        <CardHeader>
          <CardTitle>{t('versionHistory')}</CardTitle>
          <CardDescription>
            {t('timeline')}
            {versionContext.branchName && (
              <span className="ml-2 font-semibold">
                {t('onBranch', { branch: versionContext.branchName })}
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {entries.length > 0 ? (
            <div className="relative">
              {/* Timeline line */}
              <div className="absolute left-6 top-0 bottom-0 w-0.5 bg-surface-strong" />

              {/* Entries */}
              <div className="space-y-6">
                {entries.map((entry) => (
                  <div key={entry.commit.id} className="relative flex gap-4">
                    {/* Icon */}
                    <div className="relative z-10 flex items-center justify-center w-12 h-12 rounded-full bg-surface border-2 border-border-strong">
                      <GitCommit className="h-5 w-5 text-fg-muted" />
                    </div>

                    {/* Content */}
                    <div className="flex-1 pt-1.5">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            {getChangeIcon(entry.changeType)}
                            <span className="font-medium text-fg">
                              {t('revision', { revision: entry.item.revision })}
                            </span>
                            {getChangeBadge(entry.changeType)}
                          </div>
                          <p className="text-fg-secondary mt-1">
                            {entry.commit.message}
                          </p>
                          <div className="flex items-center gap-4 mt-2 text-sm text-fg-muted">
                            <span>
                              {new Date(
                                entry.commit.createdAt,
                              ).toLocaleDateString()}
                            </span>
                            {entry.author && <span>{entry.author.name}</span>}
                            {entry.previousItem && (
                              <span className="text-xs">
                                {t('fromRev', {
                                  revision: entry.previousItem.revision,
                                })}
                              </span>
                            )}
                          </div>

                          {/* Phase transition indicator */}
                          {itemType &&
                            entry.fieldChanges?.some(
                              (fc) => fc.fieldName === 'state',
                            ) &&
                            (() => {
                              const stateChange = entry.fieldChanges.find(
                                (fc) => fc.fieldName === 'state',
                              )
                              if (!stateChange) return null
                              const oldPhase = resolvePhase(
                                String(stateChange.oldValue ?? ''),
                              )
                              const newPhase = resolvePhase(
                                String(stateChange.newValue ?? ''),
                              )
                              if (
                                !oldPhase ||
                                !newPhase ||
                                oldPhase.id === newPhase.id
                              )
                                return null
                              return (
                                <div className="mt-2 flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-warning-soft border border-warning-border text-sm">
                                  <ArrowUpCircle className="h-4 w-4 text-warning-fg shrink-0" />
                                  <span className="text-warning-fg">
                                    {t('phaseTransition', {
                                      from: oldPhase.name,
                                      to: newPhase.name,
                                    })}
                                  </span>
                                </div>
                              )
                            })()}

                          {/* Field changes expand/collapse */}
                          {entry.fieldChanges &&
                            entry.fieldChanges.length > 0 && (
                              <>
                                <button
                                  onClick={() =>
                                    toggleExpanded(entry.commit.id)
                                  }
                                  className="flex items-center gap-1 mt-2 text-sm text-accent-fg hover:underline"
                                >
                                  {expandedCommits.has(entry.commit.id) ? (
                                    <ChevronUp className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                  {t('fieldsChanged', {
                                    count: entry.fieldChanges.length,
                                  })}
                                </button>

                                {expandedCommits.has(entry.commit.id) && (
                                  <FieldChangesList
                                    changes={entry.fieldChanges}
                                    itemId={itemId}
                                  />
                                )}
                              </>
                            )}
                        </div>

                        {/* Actions */}
                        {onViewHistoricalState && (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                handleViewAtCommit(entry.commit.id)
                              }
                            >
                              <Eye className="h-3 w-3 mr-1" />
                              {tc('view')}
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            !error && (
              <div className="text-center py-8 text-fg-muted">
                {t('noHistory')}
              </div>
            )
          )}
        </CardContent>
      </Card>
    </div>
  )
}
