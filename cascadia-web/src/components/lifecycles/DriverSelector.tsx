// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useQuery } from '@tanstack/react-query'
import { Check, Loader2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { driverSelector_i18n_namespace } from './DriverSelector.i18n'
import type { LifecycleDefinition } from '@cascadia/commons/lifecycles/types'
import { Badge } from '@/components/ui/Badge'
import { lifecycleListQuery } from '@/query/options/lifecycles'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface DriverSelectorProps {
  selectedDriverIds: Array<string>
  onChange: (driverIds: Array<string>) => void
  disabled?: boolean
}

export function DriverSelector({
  selectedDriverIds,
  onChange,
  disabled = false,
}: DriverSelectorProps) {
  const { t } = useTranslation(driverSelector_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // Drivers are the ECO workflows — the Driving lifecycles in the one
  // definitions list. API responses always carry the resolved lifecycleType.
  const { data: lifecycles = [], isPending: loading } =
    useQuery(lifecycleListQuery())
  const drivingLifecycles: Array<LifecycleDefinition> = lifecycles.filter(
    (w) => w.lifecycleType === 'Driving',
  )

  const toggleDriver = (driverId: string) => {
    if (disabled) return
    if (selectedDriverIds.includes(driverId)) {
      onChange(selectedDriverIds.filter((id) => id !== driverId))
    } else {
      onChange([...selectedDriverIds, driverId])
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-fg-muted py-4">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-sm">{t('loadingDrivers')}</span>
      </div>
    )
  }

  if (drivingLifecycles.length === 0) {
    return <div className="text-sm text-fg-muted py-4">{t('noDrivers')}</div>
  }

  return (
    <div className="space-y-3">
      <label className="text-sm font-medium text-fg-secondary">
        {t('allowedDrivers')}
      </label>
      <p className="text-sm text-fg-muted">
        {t('allowedDriversHelp')}
        {selectedDriverIds.length === 0 && (
          <span className="block mt-1 text-warning-fg">
            {t('noDriversWarning')}
          </span>
        )}
      </p>
      <div className="space-y-2">
        {drivingLifecycles.map((lifecycle) => {
          const isSelected = selectedDriverIds.includes(lifecycle.id)
          return (
            <button
              key={lifecycle.id}
              type="button"
              disabled={disabled}
              onClick={() => toggleDriver(lifecycle.id)}
              className={`
                w-full p-3 rounded-lg border text-left transition-all flex items-center justify-between
                ${
                  isSelected
                    ? 'border-accent bg-accent-soft'
                    : 'border-border-strong hover:border-border-strong'
                }
                ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
              `}
            >
              <div>
                <div className="font-medium text-fg">{lifecycle.name}</div>
                {lifecycle.description && (
                  <div className="text-sm text-fg-muted">
                    {lifecycle.description}
                  </div>
                )}
                {lifecycle.applicableItemTypes &&
                  lifecycle.applicableItemTypes.length > 0 && (
                    <div className="flex gap-1 mt-1">
                      {lifecycle.applicableItemTypes.map((type) => (
                        <Badge key={type} variant="outline">
                          {type}
                        </Badge>
                      ))}
                    </div>
                  )}
              </div>
              <div
                className={`
                h-5 w-5 rounded-full border-2 flex items-center justify-center
                ${
                  isSelected
                    ? 'border-accent bg-accent text-white'
                    : 'border-border-strong'
                }
              `}
              >
                {isSelected && <Check className="h-3 w-3" />}
              </div>
            </button>
          )
        })}
      </div>
      {selectedDriverIds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selectedDriverIds.map((id) => {
            const lifecycle = drivingLifecycles.find((l) => l.id === id)
            return (
              <Badge key={id} variant="secondary" className="gap-1">
                {lifecycle?.name || id}
                <button
                  type="button"
                  aria-label={tc('remove')}
                  onClick={() => toggleDriver(id)}
                  disabled={disabled}
                  className="hover:text-danger-fg"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )
          })}
        </div>
      )}
    </div>
  )
}
