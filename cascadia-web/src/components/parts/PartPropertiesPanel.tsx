// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { partPropertiesPanel_i18n_namespace } from './PartPropertiesPanel.i18n'
import type { Part } from '@cascadia/commons/items/types/part'
import { common_i18n_namespace } from '@/i18n/common.i18n'

import { PropertiesPanel, Property, PropertyList } from '@/components/ui'
import { StateBadge } from '@/components/items/StateBadge'

const TRACKING_LABELS: Record<
  NonNullable<Part['trackingMode']>,
  'notTracked' | 'lotTracked' | 'serialTracked'
> = {
  none: 'notTracked',
  lot: 'lotTracked',
  serial: 'serialTracked',
}

function formatCost(part: Part): string | undefined {
  if (!part.cost) return undefined
  const amount = Number(part.cost)
  if (Number.isNaN(amount)) return part.cost
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: part.costCurrency || 'USD',
    }).format(amount)
  } catch {
    // An unknown currency code makes Intl throw; show what is stored.
    return [part.cost, part.costCurrency].filter(Boolean).join(' ')
  }
}

function formatDate(value: Part['createdAt']): string | undefined {
  return value ? new Date(value).toLocaleDateString() : undefined
}

/**
 * The part's standing facts, read at a glance beside the page content. Shown
 * while reading; the edit form replaces it while editing. A field with no
 * value is named on the "Not set" line rather than given an empty row. The
 * item number is not repeated here: it is the page's title.
 */
export function PartPropertiesPanel({ part }: { part: Part }) {
  const { t } = useTranslation(partPropertiesPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <PropertiesPanel>
      <PropertyList>
        <Property label={t('revision')} mono>
          {part.revision}
        </Property>
        <Property label={t('state')}>
          {part.state && <StateBadge itemType="Part" state={part.state} />}
        </Property>
        <Property label={tc('name')}>{part.name}</Property>
        <Property label={tc('type')}>{part.partType}</Property>
        <Property label={t('tracking')}>
          {t(TRACKING_LABELS[part.trackingMode ?? 'none'])}
        </Property>
        <Property label={t('material')}>{part.material}</Property>
        <Property label={t('weight')}>
          {part.weight
            ? [part.weight, part.weightUnit].filter(Boolean).join(' ')
            : undefined}
        </Property>
        <Property label={t('cost')}>{formatCost(part)}</Property>
        <Property label={t('leadTime')}>
          {/* `!= null`: the API sends null for an unset lead time. */}
          {part.leadTimeDays != null
            ? t('days', { count: part.leadTimeDays })
            : undefined}
        </Property>
        <Property label={tc('created')}>{formatDate(part.createdAt)}</Property>
        <Property label={tc('lastModified')}>
          {formatDate(part.modifiedAt)}
        </Property>
      </PropertyList>
    </PropertiesPanel>
  )
}
