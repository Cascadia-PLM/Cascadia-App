// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { designMultiSelector_i18n_namespace } from './DesignMultiSelector.i18n'
import type { Design } from '@cascadia/commons/types/design'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'
import {
  Badge,
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui'

interface DesignMultiSelectorProps {
  /** List of designs to display */
  designs: Array<Design>
  /** Currently selected design IDs */
  value: Array<string>
  /** Callback when selection changes */
  onChange: (designIds: Array<string>) => void
  /** Placeholder text when no designs are selected */
  placeholder?: string
  /** Whether the selector is disabled */
  disabled?: boolean
  /** Custom className for the trigger */
  className?: string
  /** The id of a visible label that names the selector */
  'aria-labelledby'?: string
  /** A name for the selector when no visible label exists */
  'aria-label'?: string
}

/**
 * DesignMultiSelector - Multi-select dropdown for selecting multiple designs
 *
 * Used for Issues to associate them with multiple designs without branch control.
 * Displays selected designs as badges that can be removed individually.
 *
 * @example
 * ```tsx
 * <DesignMultiSelector
 *   designs={designs}
 *   value={selectedDesignIds}
 *   onChange={(ids) => setSelectedDesignIds(ids)}
 * />
 * ```
 */
export function DesignMultiSelector({
  designs,
  value,
  onChange,
  placeholder,
  disabled = false,
  className,
  'aria-labelledby': labelledBy,
  'aria-label': ariaLabel,
}: DesignMultiSelectorProps) {
  const { t } = useTranslation(designMultiSelector_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const placeholderText = placeholder ?? t('selectDesigns')
  const [open, setOpen] = useState(false)

  // Sort designs by code for consistent ordering
  const sortedDesigns = [...designs].sort((a, b) =>
    (a.code || '').localeCompare(b.code || ''),
  )

  // Filter out library designs (they're special)
  const regularDesigns = sortedDesigns.filter((d) => d.designType !== 'Library')
  const libraryDesigns = sortedDesigns.filter((d) => d.designType === 'Library')

  // Get selected design objects
  const selectedDesigns = value
    .map((id) => designs.find((d) => d.id === id))
    .filter((d): d is Design => d !== undefined)

  const handleToggle = (designId: string) => {
    if (value.includes(designId)) {
      onChange(value.filter((id) => id !== designId))
    } else {
      onChange([...value, designId])
    }
  }

  const handleRemove = (designId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    onChange(value.filter((id) => id !== designId))
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          // A combobox is not named by its content: without one of these the
          // placeholder is never read.
          aria-labelledby={labelledBy}
          aria-label={labelledBy ? undefined : (ariaLabel ?? t('designsAria'))}
          disabled={disabled}
          className={cn(
            'w-full justify-between min-h-[2.5rem] h-auto',
            className,
          )}
          data-testid="design-multi-selector"
        >
          <div className="flex flex-wrap gap-1 items-center flex-1">
            {selectedDesigns.length === 0 ? (
              <span className="text-fg-muted">{placeholderText}</span>
            ) : (
              selectedDesigns.map((design) => (
                <Badge
                  key={design.id}
                  variant="secondary"
                  className="mr-1 flex items-center gap-1"
                >
                  {design.code}
                  {!disabled && (
                    <X
                      className="h-3 w-3 cursor-pointer hover:text-danger-fg"
                      onClick={(e) => handleRemove(design.id, e)}
                    />
                  )}
                </Badge>
              ))
            )}
          </div>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0" align="start">
        <div className="max-h-[300px] overflow-y-auto p-2">
          {designs.length === 0 ? (
            <div className="py-6 text-center text-sm text-fg-muted">
              {t('noDesignsAvailable')}
            </div>
          ) : (
            <>
              {/* Regular designs */}
              {regularDesigns.map((design) => (
                <DesignCheckboxItem
                  key={design.id}
                  design={design}
                  checked={value.includes(design.id)}
                  onToggle={() => handleToggle(design.id)}
                />
              ))}

              {/* Library designs (if any) - shown separately */}
              {libraryDesigns.length > 0 && regularDesigns.length > 0 && (
                <div className="px-2 py-1.5 text-xs font-semibold text-fg-muted border-t mt-2 pt-2">
                  {tc('designLibraries')}
                </div>
              )}
              {libraryDesigns.map((design) => (
                <DesignCheckboxItem
                  key={design.id}
                  design={design}
                  checked={value.includes(design.id)}
                  onToggle={() => handleToggle(design.id)}
                />
              ))}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

interface DesignCheckboxItemProps {
  design: Design
  checked: boolean
  onToggle: () => void
}

function DesignCheckboxItem({
  design,
  checked,
  onToggle,
}: DesignCheckboxItemProps) {
  return (
    <label
      className={cn(
        'flex items-center gap-3 px-2 py-2 rounded-md cursor-pointer',
        'hover:bg-surface-muted',
        checked && 'bg-surface-muted',
      )}
    >
      <Checkbox checked={checked} onCheckedChange={onToggle} />
      <div className="flex-1 min-w-0">
        <span className="font-medium">{design.code}</span>
        <span className="ml-2 text-fg-muted truncate">{design.name}</span>
      </div>
      {checked && <Check className="h-4 w-4 text-accent-fg shrink-0" />}
    </label>
  )
}
