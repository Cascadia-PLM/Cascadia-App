// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Cog,
  Factory,
  FileText,
  FlaskConical,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { impactSummaryCards_i18n_namespace } from './ImpactSummaryCards.i18n'
import type {
  ImpactAnalysisResult,
  ImpactSeverity,
} from '@cascadia/commons/services/types/impact-analysis'
import type { ThreadDomain } from '@cascadia/commons/thread/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'

interface ImpactSummaryCardsProps {
  result: ImpactAnalysisResult
  className?: string
}

const domainIcons: Record<ThreadDomain, typeof Box> = {
  requirements: FileText,
  engineering: Cog,
  manufacturing: Factory,
  validation: FlaskConical,
  physical: Box,
}

const domainLabels: Record<ThreadDomain, string> = {
  requirements: 'Requirements',
  engineering: 'Engineering',
  manufacturing: 'Manufacturing',
  validation: 'Validation',
  physical: 'Physical',
}

const domainColors: Record<ThreadDomain, string> = {
  requirements:
    'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950',
  engineering: 'text-accent-fg bg-accent-soft',
  manufacturing: 'text-warning-fg bg-warning-soft',
  validation: 'text-success-fg bg-success-soft',
  physical: 'text-success-fg bg-success-soft',
}

const severityColors: Record<ImpactSeverity, string> = {
  critical: 'bg-danger',
  high: 'bg-warning',
  medium: 'bg-warning',
  low: 'bg-accent-soft',
}

const severityLabelKeys: Record<ImpactSeverity, string> = {
  critical: 'critical',
  high: 'high',
  medium: 'medium',
  low: 'low',
}

const domainLabelKeys: Record<ThreadDomain, string> = {
  requirements: 'requirements',
  engineering: 'engineeringDomain',
  manufacturing: 'manufacturing',
  validation: 'validation',
  physical: 'physical',
}

/**
 * Summary cards showing impact analysis results by domain and severity.
 */
export function ImpactSummaryCards({
  result,
  className,
}: ImpactSummaryCardsProps) {
  const { t } = useTranslation(impactSummaryCards_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { summary, recommendations } = result
  const domains: Array<ThreadDomain> = [
    'requirements',
    'engineering',
    'manufacturing',
    'validation',
  ]
  const severities: Array<ImpactSeverity> = [
    'critical',
    'high',
    'medium',
    'low',
  ]

  // Calculate total bar width for severity distribution
  const totalSeverity = Object.values(summary.bySeverity).reduce(
    (a, b) => a + b,
    0,
  )

  return (
    <div className={cn('space-y-4 w-full max-w-full', className)}>
      {/* Overview Card */}
      <Card className="w-full max-w-full overflow-hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-warning-fg" />
            {t('impactOverview')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="text-center p-3 rounded-lg bg-surface-muted">
              <div className="text-2xl font-bold text-fg">
                {summary.totalImpacted}
              </div>
              <div className="text-xs text-fg-muted">{t('totalImpacted')}</div>
            </div>
            <div className="text-center p-3 rounded-lg bg-danger-soft">
              <div className="text-2xl font-bold text-danger-fg">
                {summary.bySeverity.critical}
              </div>
              <div className="text-xs text-fg-muted">{tc('critical')}</div>
            </div>
            <div className="text-center p-3 rounded-lg bg-warning-soft">
              <div className="text-2xl font-bold text-warning-fg">
                {summary.bySeverity.high}
              </div>
              <div className="text-xs text-fg-muted">{tc('high')}</div>
            </div>
            <div className="text-center p-3 rounded-lg bg-accent-soft">
              <div className="text-2xl font-bold text-accent-fg">
                {summary.crossDesignCount}
              </div>
              <div className="text-xs text-fg-muted">{t('crossDesign')}</div>
            </div>
          </div>

          {/* Severity Distribution Bar */}
          {totalSeverity > 0 && (
            <div className="mt-4">
              <div className="text-xs text-fg-muted mb-1">
                {t('severityDistribution')}
              </div>
              <div className="h-3 rounded-full overflow-hidden flex bg-surface-muted">
                {severities.map((severity) => {
                  const count = summary.bySeverity[severity]
                  if (count === 0) return null
                  const width = (count / totalSeverity) * 100
                  return (
                    <div
                      key={severity}
                      className={cn(severityColors[severity], 'transition-all')}
                      style={{ width: `${width}%` }}
                      title={`${tc(severityLabelKeys[severity])}: ${count}`}
                    />
                  )
                })}
              </div>
              <div className="flex gap-4 mt-2 text-xs text-fg-muted">
                {severities.map((severity) => {
                  const count = summary.bySeverity[severity]
                  if (count === 0) return null
                  return (
                    <div key={severity} className="flex items-center gap-1">
                      <div
                        className={cn(
                          'w-2 h-2 rounded-full',
                          severityColors[severity],
                        )}
                      />
                      <span>
                        {tc(severityLabelKeys[severity])}: {count}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Domain Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {domains.map((domain) => {
          const Icon = domainIcons[domain]
          const count = summary.byDomain[domain]
          const hasItems = count > 0

          return (
            <Card
              key={domain}
              className={cn(
                'transition-colors',
                hasItems
                  ? domainColors[domain]
                  : 'bg-surface-muted text-fg-subtle',
              )}
            >
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Icon className="h-4 w-4" />
                  <span className="text-sm font-medium">
                    {tc(domainLabelKeys[domain])}
                  </span>
                </div>
                <div className="text-3xl font-bold">{count}</div>
                <div className="text-xs opacity-70">
                  {t('itemImpacted', { count })}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Recommendations Card */}
      {recommendations.length > 0 && (
        <Card className="w-full max-w-full overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg text-fg">
              {t('recommendations')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {recommendations.map((rec, index) => {
                const isWarning =
                  rec.toLowerCase().includes('critical') ||
                  rec.toLowerCase().includes('coordinate') ||
                  rec.toLowerCase().includes('review')
                const isSuccess = rec.toLowerCase().includes('no critical')

                return (
                  <li
                    key={index}
                    className={cn(
                      'flex items-start gap-2 text-sm',
                      isWarning && 'text-warning-fg',
                      isSuccess && 'text-success-fg',
                    )}
                  >
                    {isSuccess ? (
                      <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
                    ) : isWarning ? (
                      <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                    ) : (
                      <Box className="h-4 w-4 mt-0.5 flex-shrink-0 text-fg-subtle" />
                    )}
                    <span>{rec}</span>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
