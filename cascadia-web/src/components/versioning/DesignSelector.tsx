// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { designSelector_i18n_namespace } from './DesignSelector.i18n'
import type { Design } from '@cascadia/commons/types/design'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { i18n } from '@/i18n'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

interface DesignSelectorProps {
  /** List of designs to display in the dropdown */
  designs: Array<Design>
  /** Currently selected design ID */
  value?: string
  /** Callback when selection changes */
  onChange: (designId: string) => void
  /** Placeholder text when no design is selected */
  placeholder?: string
  /** Whether selection is required (disables "None" option) */
  required?: boolean
  /** Whether the selector is disabled */
  disabled?: boolean
  /** Custom className for the trigger */
  className?: string
}

/**
 * DesignSelector - Dropdown for selecting a design
 *
 * Used in item forms (Parts, Documents, Requirements) to link items to designs.
 * When a design is selected, items will be associated with that design's
 * versioning system (branches, commits, etc.)
 *
 * @example
 * ```tsx
 * <DesignSelector
 *   designs={designs}
 *   value={designId}
 *   onChange={(id) => setDesignId(id)}
 *   required
 * />
 * ```
 */
export function DesignSelector({
  designs,
  value,
  onChange,
  placeholder,
  required = false,
  disabled = false,
  className,
}: DesignSelectorProps) {
  const { t } = useTranslation(designSelector_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const placeholderText = placeholder ?? t('selectDesign')
  // Sort designs by code for consistent ordering
  const sortedDesigns = [...designs].sort((a, b) =>
    (a.code || '').localeCompare(b.code || ''),
  )

  // Filter out library designs (they're special)
  const regularDesigns = sortedDesigns.filter((p) => p.designType !== 'Library')
  const libraryDesigns = sortedDesigns.filter((p) => p.designType === 'Library')

  // Radix Select doesn't handle empty string well - use undefined for uncontrolled state
  // Only pass value if it's a valid UUID (not empty string)
  const selectValue = value && value.length > 0 ? value : undefined

  return (
    <Select
      value={selectValue}
      onValueChange={(newValue) => {
        if (newValue === 'none') {
          onChange('')
        } else {
          onChange(newValue)
        }
      }}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={tc('design')}
        className={className}
        data-testid="design-selector"
      >
        <SelectValue placeholder={placeholderText} />
      </SelectTrigger>
      <SelectContent>
        {!required && (
          <SelectItem value="none" className="text-fg-muted">
            {t('noDesign')}
          </SelectItem>
        )}

        {/* Regular designs */}
        {regularDesigns.map((design) => (
          <SelectItem key={design.id} value={design.id}>
            <span className="font-medium">{design.code}</span>
            <span className="ml-2 text-fg-muted">{design.name}</span>
          </SelectItem>
        ))}

        {/* Library designs (if any) - shown separately */}
        {libraryDesigns.length > 0 && regularDesigns.length > 0 && (
          <div className="px-2 py-1.5 text-xs font-semibold text-fg-muted">
            {tc('designLibraries')}
          </div>
        )}
        {libraryDesigns.map((design) => (
          <SelectItem key={design.id} value={design.id}>
            <span className="font-medium">{design.code}</span>
            <span className="ml-2 text-fg-muted">{design.name}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * Get design display text (code - name)
 */
export function getDesignDisplayText(design: Design | undefined): string {
  if (!design) {
    return i18n.getFixedT(null, designSelector_i18n_namespace)('unknownDesign')
  }
  return `${design.code} - ${design.name}`
}
