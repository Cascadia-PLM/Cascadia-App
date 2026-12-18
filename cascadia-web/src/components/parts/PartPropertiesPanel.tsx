// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { Part } from '@cascadia/commons/items/types/part'
import { PropertiesPanel, Property, PropertyList } from '@/components/ui'
import { StateBadge } from '@/components/items/StateBadge'

const TRACKING_LABELS: Record<NonNullable<Part['trackingMode']>, string> = {
  none: 'Not tracked',
  lot: 'Lot tracked',
  serial: 'Serial tracked',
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
  return (
    <PropertiesPanel>
      <PropertyList>
        <Property label="Revision" mono>
          {part.revision}
        </Property>
        <Property label="State">
          {part.state && <StateBadge itemType="Part" state={part.state} />}
        </Property>
        <Property label="Name">{part.name}</Property>
        <Property label="Type">{part.partType}</Property>
        <Property label="Tracking">
          {TRACKING_LABELS[part.trackingMode ?? 'none']}
        </Property>
        <Property label="Material">{part.material}</Property>
        <Property label="Weight">
          {part.weight
            ? [part.weight, part.weightUnit].filter(Boolean).join(' ')
            : undefined}
        </Property>
        <Property label="Cost">{formatCost(part)}</Property>
        <Property label="Lead time">
          {/* `!= null`: the API sends null for an unset lead time. */}
          {part.leadTimeDays != null ? `${part.leadTimeDays} days` : undefined}
        </Property>
        <Property label="Created">{formatDate(part.createdAt)}</Property>
        <Property label="Last modified">{formatDate(part.modifiedAt)}</Property>
      </PropertyList>
    </PropertiesPanel>
  )
}
