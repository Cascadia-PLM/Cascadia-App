// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Archive,
  CheckCircle2,
  GitBranch,
  GitCommit,
  Lock,
  Tag,
} from 'lucide-react'
import { TAG_TYPES } from '@cascadia/commons/versioning/branch-types'
import { contextSelector_i18n_namespace } from './ContextSelector.i18n'
import type { VersionContext } from '@cascadia/commons/versioning/version-context'
import type { ComparisonTargets } from '@cascadia/commons/thread/types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'

interface ContextSelectorProps {
  targets: ComparisonTargets
  designId: string
  value: VersionContext | null
  onChange: (context: VersionContext) => void
  label: string
}

type TabType = 'tags' | 'branches' | 'commits'

/**
 * Tabbed context selector for picking tags, branches, or commits
 * for thread comparison.
 */
export function ContextSelector({
  targets,
  designId,
  value,
  onChange,
  label,
}: ContextSelectorProps) {
  const { t } = useTranslation(contextSelector_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [activeTab, setActiveTab] = useState<TabType>('tags')

  const tagTypeLabel = (type: string): string => {
    switch (type) {
      case 'baseline':
        return t('tagTypeBaseline')
      case 'release':
        return t('tagTypeRelease')
      case 'milestone':
        return t('tagTypeMilestone')
      case TAG_TYPES.changeOrderRelease:
        return t('tagTypeChangeOrderRelease')
      default:
        return type
    }
  }

  // Group tags by type
  const tagsByType = useMemo(() => {
    const groups: Record<string, typeof targets.tags> = {}
    for (const tag of targets.tags) {
      const type = tag.tagType ?? 'other'
      if (!groups[type]) {
        groups[type] = []
      }
      groups[type].push(tag)
    }
    return groups
  }, [targets.tags])

  // Check if a context matches the current value
  const isSelected = (context: VersionContext): boolean => {
    if (!value) return false
    if (value.type !== context.type) return false

    switch (value.type) {
      case 'released':
        return (
          context.type === 'released' && value.designId === context.designId
        )
      case 'branch':
        return context.type === 'branch' && value.branchId === context.branchId
      case 'commit':
        return context.type === 'commit' && value.commitId === context.commitId
      case 'tag':
        return context.type === 'tag' && value.tagId === context.tagId
      default:
        return false
    }
  }

  return (
    <div className="space-y-3">
      <label className="text-sm font-medium text-fg-secondary">{label}</label>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border-strong">
        <button
          type="button"
          onClick={() => setActiveTab('tags')}
          className={cn(
            'flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 -mb-px transition-colors',
            activeTab === 'tags'
              ? 'border-accent text-accent-fg font-medium'
              : 'border-transparent text-fg-muted hover:text-fg-secondary',
          )}
        >
          <Tag className="h-4 w-4" />
          {t('tagsTab', { count: targets.tags.length })}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('branches')}
          className={cn(
            'flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 -mb-px transition-colors',
            activeTab === 'branches'
              ? 'border-accent text-accent-fg font-medium'
              : 'border-transparent text-fg-muted hover:text-fg-secondary',
          )}
        >
          <GitBranch className="h-4 w-4" />
          {t('branchesTab', { count: targets.branches.length })}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('commits')}
          className={cn(
            'flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 -mb-px transition-colors',
            activeTab === 'commits'
              ? 'border-accent text-accent-fg font-medium'
              : 'border-transparent text-fg-muted hover:text-fg-secondary',
          )}
        >
          <GitCommit className="h-4 w-4" />
          {t('commitsTab', { count: targets.recentCommits.length })}
        </button>
      </div>

      {/* Tab content */}
      <div className="max-h-64 overflow-y-auto border rounded-lg border-border-strong">
        {/* Tags tab */}
        {activeTab === 'tags' && (
          <div className="divide-y divide-border">
            {/* Released (main) option - always available */}
            <button
              type="button"
              onClick={() => onChange({ type: 'released', designId })}
              className={cn(
                'w-full flex items-center justify-between px-3 py-2 text-left transition-colors',
                isSelected({ type: 'released', designId })
                  ? 'bg-accent-soft'
                  : 'hover:bg-surface-muted',
              )}
            >
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-success-fg" />
                <span className="font-medium">{t('releasedMain')}</span>
              </div>
              {isSelected({ type: 'released', designId }) && (
                <CheckCircle2 className="h-4 w-4 text-accent-fg" />
              )}
            </button>

            {/* Grouped tags */}
            {Object.entries(tagsByType).map(([type, typeTags]) => (
              <div key={type}>
                <div className="px-3 py-1.5 bg-surface-muted text-xs font-medium text-fg-muted uppercase">
                  {tagTypeLabel(type)}
                </div>
                {typeTags.map((tag) => {
                  const context: VersionContext = { type: 'tag', tagId: tag.id }
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => onChange(context)}
                      className={cn(
                        'w-full flex items-center justify-between px-3 py-2 text-left transition-colors',
                        isSelected(context)
                          ? 'bg-accent-soft'
                          : 'hover:bg-surface-muted',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Tag className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                        <span>{tag.name}</span>
                        <span className="text-xs text-fg-subtle">
                          {new Date(tag.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      {isSelected(context) && (
                        <CheckCircle2 className="h-4 w-4 text-accent-fg" />
                      )}
                    </button>
                  )
                })}
              </div>
            ))}

            {targets.tags.length === 0 && (
              <div className="px-3 py-8 text-center text-sm text-fg-muted">
                {t('noTags')}
              </div>
            )}
          </div>
        )}

        {/* Branches tab */}
        {activeTab === 'branches' && (
          <div className="divide-y divide-border">
            {targets.branches.map((branch) => {
              const context: VersionContext = {
                type: 'branch',
                branchId: branch.id,
              }
              const isMain = branch.branchType === 'main'
              return (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() =>
                    isMain
                      ? onChange({ type: 'released', designId })
                      : onChange(context)
                  }
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2 text-left transition-colors',
                    isSelected(
                      isMain ? { type: 'released', designId } : context,
                    )
                      ? 'bg-accent-soft'
                      : 'hover:bg-surface-muted',
                    branch.isArchived && 'opacity-50',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <GitBranch
                      className={cn(
                        'h-4 w-4',
                        isMain ? 'text-success-fg' : 'text-warning-fg',
                      )}
                    />
                    <span className={isMain ? 'font-medium' : ''}>
                      {branch.name}
                    </span>
                    {branch.isLocked && (
                      <Lock className="h-3 w-3 text-warning-fg" />
                    )}
                    {branch.isArchived && (
                      <Archive className="h-3 w-3 text-fg-subtle" />
                    )}
                    <span className="text-xs px-1.5 py-0.5 rounded bg-surface-muted text-fg-muted">
                      {branch.branchType}
                    </span>
                  </div>
                  {isSelected(
                    isMain ? { type: 'released', designId } : context,
                  ) && <CheckCircle2 className="h-4 w-4 text-accent-fg" />}
                </button>
              )
            })}

            {targets.branches.length === 0 && (
              <div className="px-3 py-8 text-center text-sm text-fg-muted">
                {t('noBranches')}
              </div>
            )}
          </div>
        )}

        {/* Commits tab */}
        {activeTab === 'commits' && (
          <div className="divide-y divide-border">
            {targets.recentCommits.map((commit) => {
              const context: VersionContext = {
                type: 'commit',
                commitId: commit.id,
              }
              return (
                <button
                  key={commit.id}
                  type="button"
                  onClick={() => onChange(context)}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2 text-left transition-colors',
                    isSelected(context)
                      ? 'bg-accent-soft'
                      : 'hover:bg-surface-muted',
                  )}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <GitCommit className="h-4 w-4 text-fg-subtle flex-shrink-0" />
                      <span className="truncate text-sm">{commit.message}</span>
                    </div>
                    <div className="text-xs text-fg-subtle ml-6">
                      {commit.id.slice(0, 8)} &middot;{' '}
                      {new Date(commit.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  {isSelected(context) && (
                    <CheckCircle2 className="h-4 w-4 text-accent-fg flex-shrink-0" />
                  )}
                </button>
              )
            })}

            {targets.recentCommits.length === 0 && (
              <div className="px-3 py-8 text-center text-sm text-fg-muted">
                {t('noCommits')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selected value display */}
      {value && (
        <div className="text-xs text-fg-muted flex items-center gap-1">
          <CheckCircle2 className="h-3 w-3 text-success-fg" />
          {tc('selectedLabel')}{' '}
          <span className="font-medium">
            {value.type === 'released' && t('releasedMain')}
            {value.type === 'branch' &&
              targets.branches.find((b) => b.id === value.branchId)?.name}
            {value.type === 'tag' &&
              targets.tags.find((tag) => tag.id === value.tagId)?.name}
            {value.type === 'commit' &&
              targets.recentCommits
                .find((c) => c.id === value.commitId)
                ?.message.slice(0, 40)}
          </span>
        </div>
      )}
    </div>
  )
}
