// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  AlertTriangle,
  CheckCircle2,
  Cog,
  Factory,
  FileText,
  FlaskConical,
  Package,
} from 'lucide-react'
import type {
  GapAnalysisResult,
  GapSeverity,
} from '@/services/types/gap-analysis'
import type { ThreadDomain } from '@cascadia/commons/thread/types'
import { useThreadDomainEnabled } from '@/hooks/useFeatureModules'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui'
import { cn } from '@/utils'

interface GapSummaryCardsProps {
  result: GapAnalysisResult
  className?: string
}

const domainIcons: Record<ThreadDomain, typeof Cog> = {
  requirements: FileText,
  engineering: Cog,
  manufacturing: Factory,
  validation: FlaskConical,
  physical: Package,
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

const severityColors: Record<GapSeverity, string> = {
  critical: 'bg-danger',
  major: 'bg-warning',
  minor: 'bg-accent-soft',
}

const ALL_DOMAINS: Array<ThreadDomain> = [
  'requirements',
  'engineering',
  'manufacturing',
  'validation',
]

const severityLabels: Record<GapSeverity, string> = {
  critical: 'Critical',
  major: 'Major',
  minor: 'Minor',
}

/**
 * Summary cards showing gap analysis results with completeness score,
 * severity distribution, and domain breakdown.
 */
export function GapSummaryCards({ result, className }: GapSummaryCardsProps) {
  const { summary, coverage } = result
  const domainEnabled = useThreadDomainEnabled()
  const domains = ALL_DOMAINS.filter(domainEnabled)
  const severities: Array<GapSeverity> = ['critical', 'major', 'minor']

  // Calculate total bar width for severity distribution
  const totalSeverity = Object.values(summary.bySeverity).reduce(
    (a, b) => a + b,
    0,
  )

  // Helper to get completeness ring color
  const getCompletenessColor = (value: number) => {
    if (value >= 90) return 'text-success-fg'
    if (value >= 70) return 'text-accent-fg'
    if (value >= 50) return 'text-warning-fg'
    return 'text-danger-fg'
  }

  // Calculate coverage percentages
  const reqTotal = coverage.requirements.total
  const allocatedPercent =
    reqTotal > 0
      ? Math.round((coverage.requirements.allocated / reqTotal) * 100)
      : 100
  const satisfiedPercent =
    reqTotal > 0
      ? Math.round((coverage.requirements.satisfied / reqTotal) * 100)
      : 100
  const verifiedPercent =
    reqTotal > 0
      ? Math.round((coverage.requirements.verified / reqTotal) * 100)
      : 100
  const suspectCount = coverage.requirements.suspect
  const suspectPercent =
    reqTotal > 0 ? Math.round((suspectCount / reqTotal) * 100) : 0
  const testedPercent =
    coverage.engineering.total > 0
      ? Math.round(
          (coverage.engineering.tested / coverage.engineering.total) * 100,
        )
      : 100

  return (
    <div className={cn('space-y-4 w-full max-w-full', className)}>
      {/* Main Overview Card */}
      <Card className="w-full max-w-full overflow-hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg flex items-center gap-2">
            {summary.completeness >= 90 ? (
              <CheckCircle2 className="h-5 w-5 text-success-fg" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-warning-fg" />
            )}
            Design Completeness
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            {/* Completeness Score */}
            <div className="col-span-1 flex flex-col items-center justify-center p-4 rounded-lg bg-surface-muted">
              <div
                className={cn(
                  'text-4xl font-bold',
                  getCompletenessColor(summary.completeness),
                )}
              >
                {summary.completeness}%
              </div>
              <div className="text-xs text-fg-muted mt-1">Completeness</div>
            </div>

            {/* Severity Counts */}
            <div className="text-center p-3 rounded-lg bg-danger-soft">
              <div className="text-2xl font-bold text-danger-fg">
                {summary.bySeverity.critical}
              </div>
              <div className="text-xs text-fg-muted">Critical</div>
            </div>
            <div className="text-center p-3 rounded-lg bg-warning-soft">
              <div className="text-2xl font-bold text-warning-fg">
                {summary.bySeverity.major}
              </div>
              <div className="text-xs text-fg-muted">Major</div>
            </div>
            <div className="text-center p-3 rounded-lg bg-accent-soft">
              <div className="text-2xl font-bold text-accent-fg">
                {summary.bySeverity.minor}
              </div>
              <div className="text-xs text-fg-muted">Minor</div>
            </div>
            <div className="text-center p-3 rounded-lg bg-surface-muted">
              <div className="text-2xl font-bold text-fg">
                {summary.totalGaps}
              </div>
              <div className="text-xs text-fg-muted">Total Gaps</div>
            </div>
          </div>

          {/* Severity Distribution Bar */}
          {totalSeverity > 0 && (
            <div className="mt-4">
              <div className="text-xs text-fg-muted mb-1">Gap Distribution</div>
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
                      title={`${severityLabels[severity]}: ${count}`}
                    />
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-4 mt-2 text-xs text-fg-muted">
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
                        {severityLabels[severity]}: {count}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Coverage Metrics Card */}
      <Card className="w-full max-w-full overflow-hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">Coverage Metrics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 overflow-hidden">
          {/* Requirements Coverage */}
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm font-medium">
                Requirements Allocated
              </span>
              <span className="text-sm text-fg-secondary">
                {coverage.requirements.allocated}/{coverage.requirements.total}{' '}
                ({allocatedPercent}%)
              </span>
            </div>
            <div className="w-full bg-surface-strong rounded-full h-2">
              <div
                className="bg-purple-600 h-2 rounded-full transition-all"
                style={{ width: `${allocatedPercent}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm font-medium">
                Requirements Satisfied
              </span>
              <span className="text-sm text-fg-secondary">
                {coverage.requirements.satisfied}/{coverage.requirements.total}{' '}
                ({satisfiedPercent}%)
              </span>
            </div>
            <div className="w-full bg-surface-strong rounded-full h-2">
              <div
                className="bg-accent h-2 rounded-full transition-all"
                style={{ width: `${satisfiedPercent}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm font-medium">Requirements Verified</span>
              <span className="text-sm text-fg-secondary">
                {coverage.requirements.verified}/{coverage.requirements.total} (
                {verifiedPercent}%)
              </span>
            </div>
            <div className="w-full bg-surface-strong rounded-full h-2">
              <div
                className="bg-success h-2 rounded-full transition-all"
                style={{ width: `${verifiedPercent}%` }}
              />
            </div>
          </div>

          {/* Suspect links count against trust, not coverage: the claims are
              still there, one end has moved on since they were affirmed. */}
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm font-medium">
                Requirements with Suspect Links
              </span>
              <span className="text-sm text-fg-secondary">
                {suspectCount}/{coverage.requirements.total} ({suspectPercent}
                %)
              </span>
            </div>
            <div className="w-full bg-surface-strong rounded-full h-2">
              <div
                className="bg-warning h-2 rounded-full transition-all"
                style={{ width: `${suspectPercent}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm font-medium">Parts Tested</span>
              <span className="text-sm text-fg-secondary">
                {coverage.engineering.tested}/{coverage.engineering.total} (
                {testedPercent}%)
              </span>
            </div>
            <div className="w-full bg-surface-strong rounded-full h-2">
              <div
                className="bg-accent h-2 rounded-full transition-all"
                style={{ width: `${testedPercent}%` }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Domain Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {domains.map((domain) => {
          const Icon = domainIcons[domain]
          const count = summary.byDomain[domain]
          const hasGaps = count > 0

          return (
            <Card
              key={domain}
              className={cn(
                'transition-colors',
                hasGaps
                  ? domainColors[domain]
                  : 'bg-surface-muted text-fg-subtle',
              )}
            >
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Icon className="h-4 w-4" />
                  <span className="text-sm font-medium">
                    {domainLabels[domain]}
                  </span>
                </div>
                <div className="text-3xl font-bold">{count}</div>
                <div className="text-xs opacity-70">
                  {count === 1 ? 'gap' : 'gaps'}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
