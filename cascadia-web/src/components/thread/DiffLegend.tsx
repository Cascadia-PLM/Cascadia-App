// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { Circle, Minus, Plus, RefreshCw } from 'lucide-react'
import { diffLegend_i18n_namespace } from './DiffLegend.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'

interface DiffLegendProps {
  showUnchanged?: boolean
  className?: string
}

/**
 * Legend showing diff status colors for thread comparison view.
 */
export function DiffLegend({
  showUnchanged = true,
  className,
}: DiffLegendProps) {
  const { t } = useTranslation(diffLegend_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <div className={cn('flex items-center gap-4 flex-wrap', className)}>
      <div className="flex items-center gap-1.5">
        <div className="w-4 h-4 rounded-full bg-success flex items-center justify-center">
          <Plus className="h-2.5 w-2.5 text-white" />
        </div>
        <span className="text-xs text-fg-secondary">{tc('added')}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="w-4 h-4 rounded-full bg-danger flex items-center justify-center">
          <Minus className="h-2.5 w-2.5 text-white" />
        </div>
        <span className="text-xs text-fg-secondary">{tc('removed')}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="w-4 h-4 rounded-full bg-warning flex items-center justify-center">
          <RefreshCw className="h-2.5 w-2.5 text-white" />
        </div>
        <span className="text-xs text-fg-secondary">{tc('modified')}</span>
      </div>

      {showUnchanged && (
        <div className="flex items-center gap-1.5">
          <div className="w-4 h-4 rounded-full bg-surface-stronger flex items-center justify-center">
            <Circle className="h-2.5 w-2.5 text-fg-muted" />
          </div>
          <span className="text-xs text-fg-secondary">{tc('unchanged')}</span>
        </div>
      )}

      <div className="h-4 border-l border-border-strong mx-1" />

      <div className="flex items-center gap-1.5">
        <div className="w-6 h-0.5 bg-success" />
        <span className="text-xs text-fg-secondary">{t('newLink')}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <div
          className="w-6 h-0.5 bg-danger"
          style={{ borderStyle: 'dashed' }}
        />
        <span className="text-xs text-fg-secondary">{t('removedLink')}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="w-6 h-0.5 bg-warning" />
        <span className="text-xs text-fg-secondary">{t('changedLink')}</span>
      </div>
    </div>
  )
}
