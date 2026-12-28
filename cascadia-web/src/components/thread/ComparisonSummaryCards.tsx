// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  ArrowRight,
  GitCompare,
  Minus,
  Plus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { comparisonSummaryCards_i18n_namespace } from './ComparisonSummaryCards.i18n'
import type { ThreadComparisonStats } from '@cascadia/commons/thread/types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'

interface ComparisonSummaryCardsProps {
  stats: ThreadComparisonStats
}

interface CoverageChange {
  before: number
  after: number
}

function CoverageIndicator({
  label,
  change,
}: {
  label: string
  change: CoverageChange
}) {
  const diff = change.after - change.before
  const isPositive = diff > 0
  const isNegative = diff < 0
  const isUnchanged = diff === 0

  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-xs text-fg-muted">{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-xs text-fg-subtle">{change.before}%</span>
        <ArrowRight className="h-3 w-3 text-fg-subtle" />
        <span
          className={cn(
            'text-xs font-medium',
            isPositive && 'text-success-fg',
            isNegative && 'text-danger-fg',
            isUnchanged && 'text-fg-secondary',
          )}
        >
          {change.after}%
        </span>
        {!isUnchanged && (
          <span
            className={cn(
              'text-xs flex items-center',
              isPositive && 'text-success-fg',
              isNegative && 'text-danger-fg',
            )}
          >
            {isPositive ? (
              <TrendingUp className="h-3 w-3" />
            ) : (
              <TrendingDown className="h-3 w-3" />
            )}
            {isPositive ? '+' : ''}
            {diff.toFixed(1)}%
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * Summary cards showing comparison statistics between two thread contexts.
 */
export function ComparisonSummaryCards({ stats }: ComparisonSummaryCardsProps) {
  const { t } = useTranslation(comparisonSummaryCards_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const hasChanges =
    stats.nodesAdded > 0 ||
    stats.nodesRemoved > 0 ||
    stats.nodesModified > 0 ||
    stats.relationshipsAdded > 0 ||
    stats.relationshipsRemoved > 0 ||
    stats.relationshipsModified > 0

  return (
    <div className="space-y-4">
      {/* Node changes */}
      <div className="grid grid-cols-4 gap-3">
        <div className="p-3 rounded-lg bg-success-soft border border-success-border">
          <div className="flex items-center gap-2 text-success-fg">
            <Plus className="h-4 w-4" />
            <span className="text-sm font-medium">{tc('added')}</span>
          </div>
          <p className="text-2xl font-bold text-success-fg mt-1">
            {stats.nodesAdded}
          </p>
          <p className="text-xs text-success-fg">{t('nodes')}</p>
        </div>

        <div className="p-3 rounded-lg bg-danger-soft border border-danger-border">
          <div className="flex items-center gap-2 text-danger-fg">
            <Minus className="h-4 w-4" />
            <span className="text-sm font-medium">{tc('removed')}</span>
          </div>
          <p className="text-2xl font-bold text-danger-fg mt-1">
            {stats.nodesRemoved}
          </p>
          <p className="text-xs text-danger-fg">{t('nodes')}</p>
        </div>

        <div className="p-3 rounded-lg bg-warning-soft border border-warning-border">
          <div className="flex items-center gap-2 text-warning-fg">
            <RefreshCw className="h-4 w-4" />
            <span className="text-sm font-medium">{tc('modified')}</span>
          </div>
          <p className="text-2xl font-bold text-warning-fg mt-1">
            {stats.nodesModified}
          </p>
          <p className="text-xs text-warning-fg">
            {t('nodesWithFields', { count: stats.totalFieldChanges })}
          </p>
        </div>

        <div className="p-3 rounded-lg bg-surface-muted border border-border-strong">
          <div className="flex items-center gap-2 text-fg-secondary">
            <GitCompare className="h-4 w-4" />
            <span className="text-sm font-medium">{tc('total')}</span>
          </div>
          <p className="text-2xl font-bold text-fg-secondary mt-1">
            {stats.totalNodes}
          </p>
          <p className="text-xs text-fg-muted">
            {t('unchangedCount', { count: stats.nodesUnchanged })}
          </p>
        </div>
      </div>

      {/* Domain breakdown */}
      {hasChanges && (
        <div className="grid grid-cols-4 gap-3">
          {(
            [
              'requirements',
              'engineering',
              'manufacturing',
              'validation',
            ] as const
          ).map((domain) => {
            const domainStats = stats.changesByDomain[domain]
            const hasChangesInDomain =
              domainStats.added > 0 ||
              domainStats.removed > 0 ||
              domainStats.modified > 0

            if (!hasChangesInDomain) return null

            return (
              <div
                key={domain}
                className="p-2 rounded-lg bg-surface-muted border border-border-strong"
              >
                <p className="text-xs font-medium text-fg-muted uppercase mb-1">
                  {t(
                    domain === 'requirements'
                      ? 'domainRequirements'
                      : domain === 'engineering'
                        ? 'domainEngineering'
                        : domain === 'manufacturing'
                          ? 'domainManufacturing'
                          : 'domainValidation',
                  )}
                </p>
                <div className="flex gap-2 text-xs">
                  {domainStats.added > 0 && (
                    <span className="text-success-fg">
                      +{domainStats.added}
                    </span>
                  )}
                  {domainStats.removed > 0 && (
                    <span className="text-danger-fg">
                      -{domainStats.removed}
                    </span>
                  )}
                  {domainStats.modified > 0 && (
                    <span className="text-warning-fg">
                      ~{domainStats.modified}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Relationship changes */}
      {(stats.relationshipsAdded > 0 ||
        stats.relationshipsRemoved > 0 ||
        stats.relationshipsModified > 0) && (
        <div className="p-3 rounded-lg bg-surface-muted border border-border-strong">
          <p className="text-sm font-medium text-fg-secondary mb-2">
            {t('relationshipChanges')}
          </p>
          <div className="flex gap-4 text-sm">
            {stats.relationshipsAdded > 0 && (
              <span className="text-success-fg flex items-center gap-1">
                <Plus className="h-3 w-3" />
                {t('relationshipAdded', {
                  count: stats.relationshipsAdded,
                })}
              </span>
            )}
            {stats.relationshipsRemoved > 0 && (
              <span className="text-danger-fg flex items-center gap-1">
                <Minus className="h-3 w-3" />
                {t('relationshipRemoved', {
                  count: stats.relationshipsRemoved,
                })}
              </span>
            )}
            {stats.relationshipsModified > 0 && (
              <span className="text-warning-fg flex items-center gap-1">
                <RefreshCw className="h-3 w-3" />
                {t('relationshipModified', {
                  count: stats.relationshipsModified,
                })}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Coverage changes */}
      <div className="p-3 rounded-lg bg-surface-muted border border-border-strong">
        <p className="text-sm font-medium text-fg-secondary mb-2">
          {t('coverageChanges')}
        </p>
        <div className="space-y-1">
          <CoverageIndicator
            label={t('mbomCoverage')}
            change={stats.coverageChanges.mbomCoverage}
          />
          <CoverageIndicator
            label={t('requirementsCoverage')}
            change={stats.coverageChanges.requirementsCoverage}
          />
          <CoverageIndicator
            label={t('testCoverage')}
            change={stats.coverageChanges.testCoverage}
          />
        </div>
      </div>

      {/* No changes message */}
      {!hasChanges && (
        <div className="p-4 text-center text-fg-muted bg-surface-muted rounded-lg border border-border-strong">
          <GitCompare className="h-8 w-8 mx-auto mb-2 text-fg-subtle" />
          <p className="text-sm">{t('noChanges')}</p>
          <p className="text-xs text-fg-subtle mt-1">{t('identicalThread')}</p>
        </div>
      )}
    </div>
  )
}
