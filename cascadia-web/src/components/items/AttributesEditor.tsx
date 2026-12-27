// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { attributesEditor_i18n_namespace } from './AttributesEditor.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'


import { cn } from '@/utils'
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
} from '@/components/ui'
import {
  attributeEntriesInRowOrder,
  sortedAttributeKeys,
} from '@/utils/attribute-order'

interface AttributesEditorProps {
  value: Record<string, unknown>
  onChange: (attributes: Record<string, unknown>) => void
  disabled?: boolean
  /** Additional classes for the outer border wrapper (use 'border-0' to suppress when inside a Card) */
  className?: string
  /** Shown when there is nothing to list. */
  emptyMessage?: string
  /** A small heading and tighter padding, for use inside a dialog. */
  compact?: boolean
}

/**
 * Render one attribute value as display text.
 *
 * `items.attributes` is a JSON document, so a value can be an object or an
 * array. Passing one of those to React as a child throws, and `String(v)`
 * gives `[object Object]` - both of which this replaces. Exported because
 * every read-only attribute list on an item detail page needs the same thing.
 */
export function formatAttributeValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value !== 'object') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    // A circular structure is not something the column can hold, but the
    // editor should still render the row rather than throw.
    return String(value)
  }
}

/**
 * A reusable component for editing key-value attributes on items.
 * Renders inside a collapsible section with add/edit/remove operations.
 *
 * Editing is for string values, which is what a person types here. A
 * structured value - a catalog snapshot written by design-engine
 * materialization, say - is shown read-only as JSON and passed back through
 * `onChange` untouched, because every caller saves the whole map: coercing it
 * into this editor's text input would destroy it on the next save of any
 * unrelated field. Renaming its key and deleting it still work.
 */
export function AttributesEditor({
  value,
  onChange,
  disabled = false,
  className,
  emptyMessage,
  compact = false,
}: AttributesEditorProps) {
  const { t } = useTranslation(attributesEditor_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [isOpen, setIsOpen] = useState(false)
  // Rows open in the same alphabetical order as the read-only lists, then stay
  // where they are while editing. Sorting on every render would move the row
  // being typed into as its key changed, and the next keystroke would land in
  // whichever row slid into its place.
  const [rowOrder, setRowOrder] = useState(() => sortedAttributeKeys(value))
  const entries = attributeEntriesInRowOrder(value, rowOrder)

  const attributeCount = entries.length

  const handleAddAttribute = () => {
    // Find a unique key name
    let index = 1
    let newKey = `attribute${index}`
    while (newKey in value) {
      index++
      newKey = `attribute${index}`
    }
    onChange({ ...value, [newKey]: '' })
    setRowOrder((order) => [...order, newKey])
    setIsOpen(true)
  }

  const handleKeyChange = (oldKey: string, newKey: string) => {
    const trimmed = newKey.trim()
    if (oldKey === newKey || !trimmed) return

    // Build new object preserving order, replacing old key with new key
    const newAttributes: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value)) {
      if (key === oldKey) {
        newAttributes[trimmed] = val
      } else {
        newAttributes[key] = val
      }
    }
    onChange(newAttributes)
    // The renamed row keeps its place.
    setRowOrder((order) => order.map((key) => (key === oldKey ? trimmed : key)))
  }

  const handleValueChange = (key: string, newValue: string) => {
    onChange({ ...value, [key]: newValue })
  }

  const handleRemove = (keyToRemove: string) => {
    const { [keyToRemove]: _, ...rest } = value
    onChange(rest)
  }

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <div className={cn('border rounded-lg', className)}>
        <CollapsibleTrigger
          className={cn(
            'flex w-full items-center justify-between text-left hover:bg-surface-muted rounded-lg transition-colors',
            compact ? 'px-3 py-2' : 'p-4',
          )}
        >
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold leading-none">
              {t('customAttributes')}
            </span>
            {attributeCount > 0 && (
              <Badge variant="secondary">{attributeCount}</Badge>
            )}
          </div>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className={cn('space-y-3', compact ? 'px-3 pb-3' : 'px-4 pb-4')}>
            {entries.length === 0 ? (
              <p className="text-sm text-fg-muted py-2">
                {emptyMessage ?? t('noCustomAttributes')}
              </p>
            ) : (
              <div className="space-y-2">
                {entries.map(([key, val], index) => {
                  const isText = typeof val === 'string'
                  return (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        value={key}
                        onChange={(e) => handleKeyChange(key, e.target.value)}
                        onBlur={(e) => {
                          // Clean up empty keys on blur
                          if (!e.target.value.trim()) {
                            handleRemove(key)
                          }
                        }}
                        placeholder={t('key')}
                        className="flex-1"
                        disabled={disabled}
                      />
                      <Input
                        value={formatAttributeValue(val)}
                        onChange={(e) => handleValueChange(key, e.target.value)}
                        placeholder={t('value')}
                        className={cn('flex-1', !isText && 'text-fg-muted')}
                        disabled={disabled}
                        readOnly={!isText}
                        title={isText ? undefined : t('structuredTitle')}
                      />
                      <Button
                        aria-label={tc('delete')}
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemove(key)}
                        disabled={disabled}
                        className="text-danger-fg hover:text-danger-fg hover:bg-danger-soft shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddAttribute}
              disabled={disabled}
              className="mt-2"
            >
              <Plus className="h-4 w-4 mr-2" />
              {t('addAttribute')}
            </Button>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
