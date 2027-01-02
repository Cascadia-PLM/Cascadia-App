// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { catalogEntry } from '@cascadia/commons/items/relationships/catalog'
import { traceImpactSummary_i18n_namespace } from './TraceImpactSummary.i18n'
import type {
  ReleaseTraceImpact,
  ReleaseTraceImpactLink,
} from '@/query/options/change-orders'
import i18n from '@/i18n/i18n'

/** How many of the affected claims the dialog lists before "and N more". */
const SHOWN = 8

/** "PN-001 revised" / "REQ-004 revised": the end that moved, by number. */
function reasonText(link: ReleaseTraceImpactLink): string {
  const t = i18n.getFixedT(null, traceImpactSummary_i18n_namespace)
  return link.reasons
    .map((reason) =>
      t('revised', {
        itemNumber:
          reason === 'source_revised'
            ? link.source.itemNumber
            : link.target.itemNumber,
      }),
    )
    .join(', ')
}

/**
 * The trace-impact section of the release preview: the claims this release
 * will leave suspect, so a reviewer approves knowing what will need a look.
 * Rendered only when there is something to say; it never blocks the release.
 */
export function TraceImpactSummary({ impact }: { impact: ReleaseTraceImpact }) {
  const { t } = useTranslation(traceImpactSummary_i18n_namespace)
  const links = impact.links ?? []
  const shown = links.slice(0, SHOWN)
  const more = impact.suspectAfterRelease - shown.length
  const count = impact.suspectAfterRelease
  const newly =
    impact.newlySuspect < count
      ? t('newlySuffix', { count: impact.newlySuspect })
      : ''

  return (
    <div className="mt-2 rounded-md border border-warning-border bg-white/60 dark:bg-black/20 p-2 text-xs">
      <div className="flex items-center gap-1 font-medium text-warning-fg">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{t('suspectLinks', { count, newly })}</span>
      </div>
      {shown.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-warning-fg">
          {shown.map((link) => (
            <li key={link.relationshipId}>
              <span className="font-mono">{link.source.itemNumber}</span>{' '}
              {catalogEntry(link.relationshipType)?.label.toLowerCase() ??
                link.relationshipType}{' '}
              <span className="font-mono">{link.target.itemNumber}</span>
              {' — '}
              {reasonText(link)}
            </li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <div className="mt-1 text-warning-fg">
          {t('andMore', { count: more })}
        </div>
      )}
      <div className="mt-1 text-warning-fg">{t('releaseNote')}</div>
    </div>
  )
}
