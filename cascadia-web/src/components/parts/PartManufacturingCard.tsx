// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { partManufacturingCard_i18n_namespace } from './PartManufacturingCard.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'


import type { Part } from '@cascadia/commons/items/types/part'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldList,
  ViewEditBadge,
  ViewEditCurrency,
  ViewEditNumber,
  ViewEditText,
} from '@/components/ui'

// Shared with the design page's in-place part form, so both offer the one
// list of types.
export const PART_TYPE_OPTION_VALUES = [
  { value: 'Manufacture', labelKey: 'manufacture' },
  { value: 'Purchase', labelKey: 'purchase' },
  { value: 'Software', labelKey: 'software' },
  { value: 'Phantom', labelKey: 'phantom' },
] as const

const TRACKING_MODE_OPTIONS = [
  { value: 'none', labelKey: 'notTracked' },
  { value: 'lot', labelKey: 'lotTracked' },
  { value: 'serial', labelKey: 'serialTracked' },
] as const

const WEIGHT_UNIT_OPTIONS = [
  { value: 'kg', label: 'kg' },
  { value: 'g', label: 'g' },
  { value: 'lb', label: 'lb' },
  { value: 'oz', label: 'oz' },
]

const CURRENCY_OPTIONS = [
  { value: 'USD', label: 'USD' },
  { value: 'EUR', label: 'EUR' },
  { value: 'GBP', label: 'GBP' },
  { value: 'JPY', label: 'JPY' },
]

/**
 * Production and sourcing fields: type, tracking policy, material, weight,
 * cost, lead time.
 *
 * Takes both parts because the page shows the *displayed* version's values
 * while reading, and the *edited* draft while editing — the same pair every
 * field card on this page threads. The option lists live here rather than in
 * PartDetail because nothing else uses them.
 */
export function PartManufacturingCard({
  edited,
  displayed,
  isEditing,
  onFieldChange,
}: {
  edited: Part
  displayed: Part
  isEditing: boolean
  onFieldChange: (field: keyof Part, value: unknown) => void
}) {
  const { t } = useTranslation(partManufacturingCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const updateField = onFieldChange
  const PART_TYPE_OPTIONS = PART_TYPE_OPTION_VALUES.map((o) => ({
    value: o.value,
    label: t(o.labelKey),
  }))
  const trackingOptions = TRACKING_MODE_OPTIONS.map((o) => ({
    value: o.value,
    label: t(o.labelKey),
  }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <ViewEditBadge
            label={tc('type')}
            value={isEditing ? edited.partType : displayed.partType}
            onChange={(v) => updateField('partType', v)}
            isEditing={isEditing}
            options={PART_TYPE_OPTIONS}
            variant={(v) => {
              const m: Record<
                string,
                'default' | 'secondary' | 'success' | 'outline'
              > = {
                Manufacture: 'default',
                Purchase: 'secondary',
                Software: 'success',
                Phantom: 'outline',
              }
              return m[v] || 'default'
            }}
          />
          <ViewEditBadge
            label={t('tracking')}
            value={
              isEditing
                ? (edited.trackingMode ?? 'none')
                : (displayed.trackingMode ?? 'none')
            }
            onChange={(v) => updateField('trackingMode', v)}
            isEditing={isEditing}
            options={trackingOptions}
            variant={(v) => {
              const m: Record<
                string,
                'default' | 'secondary' | 'success' | 'outline'
              > = {
                none: 'outline',
                lot: 'secondary',
                serial: 'success',
              }
              return m[v] || 'outline'
            }}
          />
          <ViewEditText
            label={t('material')}
            value={isEditing ? edited.material : displayed.material}
            onChange={(v) => updateField('material', v)}
            isEditing={isEditing}
            placeholder={t('materialPlaceholder')}
          />
          <ViewEditNumber
            label={t('weight')}
            value={isEditing ? edited.weight : displayed.weight}
            onChange={(v) => updateField('weight', v)}
            isEditing={isEditing}
            unitOptions={WEIGHT_UNIT_OPTIONS}
            unitValue={isEditing ? edited.weightUnit : displayed.weightUnit}
            onUnitChange={(v) => updateField('weightUnit', v)}
            step="0.001"
          />
          <ViewEditCurrency
            label={t('cost')}
            value={isEditing ? edited.cost : displayed.cost}
            onChange={(v) => updateField('cost', v)}
            isEditing={isEditing}
            currency={isEditing ? edited.costCurrency : displayed.costCurrency}
            currencyOptions={CURRENCY_OPTIONS}
            onCurrencyChange={(v) => updateField('costCurrency', v)}
          />
          <ViewEditNumber
            label={t('leadTime')}
            value={isEditing ? edited.leadTimeDays : displayed.leadTimeDays}
            onChange={(v) =>
              updateField('leadTimeDays', v ? parseInt(v) : undefined)
            }
            isEditing={isEditing}
            unit={t('days')}
            min={0}
          />
        </FieldList>
      </CardContent>
    </Card>
  )
}
