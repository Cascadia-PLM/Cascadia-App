// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { lifecycleTypeSelector_i18n_namespace } from './LifecycleTypeSelector.i18n'
import type { LifecycleType } from '@cascadia/commons/lifecycles/types'

interface LifecycleTypeSelectorProps {
  value: LifecycleType
  onChange: (type: LifecycleType) => void
  disabled?: boolean
}

const lifecycleTypeInfo = {
  Free: {
    labelKey: 'freeLabel',
    descriptionKey: 'freeDescription',
    examplesKey: 'freeExamples',
  },
  Driven: {
    labelKey: 'drivenLabel',
    descriptionKey: 'drivenDescription',
    examplesKey: 'drivenExamples',
  },
  Driving: {
    labelKey: 'drivingLabel',
    descriptionKey: 'drivingDescription',
    examplesKey: 'drivingExamples',
  },
} as const satisfies Record<
  LifecycleType,
  { labelKey: string; descriptionKey: string; examplesKey: string }
>

export function LifecycleTypeSelector({
  value,
  onChange,
  disabled = false,
}: LifecycleTypeSelectorProps) {
  const { t } = useTranslation(lifecycleTypeSelector_i18n_namespace)
  return (
    <div className="space-y-3">
      <label className="text-sm font-medium text-fg-secondary">
        {t('lifecycleType')}
      </label>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(Object.keys(lifecycleTypeInfo) as Array<LifecycleType>).map(
          (type) => {
            const info = lifecycleTypeInfo[type]
            const isSelected = value === type
            return (
              <button
                key={type}
                type="button"
                disabled={disabled}
                onClick={() => onChange(type)}
                className={`
                  p-4 rounded-lg border-2 text-left transition-all
                  ${
                    isSelected
                      ? 'border-accent bg-accent-soft'
                      : 'border-border-strong hover:border-border-strong'
                  }
                  ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                `}
              >
                <div className="font-medium text-fg">{t(info.labelKey)}</div>
                <div className="text-sm text-fg-secondary mt-1">
                  {t(info.descriptionKey)}
                </div>
                <div className="text-xs text-fg-muted mt-2 flex items-center gap-1">
                  <Info className="h-3 w-3" />
                  {t(info.examplesKey)}
                </div>
              </button>
            )
          },
        )}
      </div>
      {value === 'Driven' && (
        <div className="text-sm text-warning-fg bg-warning-soft p-3 rounded-lg">
          {t('drivenNotice')}
        </div>
      )}
      {value === 'Driving' && (
        <div className="text-sm text-accent-fg bg-accent-soft p-3 rounded-lg">
          {t('drivingNotice')}
        </div>
      )}
    </div>
  )
}
