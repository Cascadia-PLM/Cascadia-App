// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ArrowLeft, Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { historicalViewBanner_i18n_namespace } from './HistoricalViewBanner.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import { Button } from '@/components/ui'

interface HistoricalViewBannerProps {
  context: VersionContext
  onReturnToCurrent: () => void
}

export function HistoricalViewBanner({
  context,
  onReturnToCurrent,
}: HistoricalViewBannerProps) {
  const { t } = useTranslation(historicalViewBanner_i18n_namespace)
  // Get display label for context
  const getContextLabel = () => {
    if (context.type === 'tag') {
      return (
        context.tagName || t('tag', { id: context.tagId?.slice(0, 8) ?? '' })
      )
    }
    if (context.type === 'commit') {
      return t('commit', { id: context.commitId?.slice(0, 8) ?? '' })
    }
    return t('historicalState')
  }

  return (
    <div className="bg-warning-soft border border-warning-border rounded-lg p-4 mb-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-warning-soft rounded-full">
            <Clock className="h-5 w-5 text-warning-fg" />
          </div>
          <div>
            <h3 className="font-semibold text-warning-fg">
              {t('viewingHistorical')}
            </h3>
            <p className="text-sm text-warning-fg">{getContextLabel()}</p>
          </div>
        </div>

        <Button
          variant="outline"
          onClick={onReturnToCurrent}
          className="border-warning-border text-warning-fg hover:bg-warning-soft"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {t('returnToCurrent')}
        </Button>
      </div>

      <div className="mt-3 text-sm text-warning-fg">{t('notice')}</div>
    </div>
  )
}
