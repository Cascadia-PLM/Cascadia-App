// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from './Button'
import { Input } from './Input'
import { Popover, PopoverContent, PopoverTrigger } from './Popover'
import { useFormFieldControl } from './FormField'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'

export interface SearchableSelectOption {
  value: string
  label: string
  group?: string
}

interface SearchableSelectProps {
  value?: string
  onValueChange: (value: string) => void
  options: Array<SearchableSelectOption>
  placeholder?: string
  searchPlaceholder?: string
  emptyMessage?: string
  className?: string
  /** The id of a visible label that names the select */
  'aria-labelledby'?: string
  /** A name for the select when no visible label exists */
  'aria-label'?: string
}

export function SearchableSelect({
  value,
  onValueChange,
  options,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  className,
  'aria-labelledby': labelledBy,
  'aria-label': ariaLabel,
}: SearchableSelectProps) {
  const { t } = useTranslation(common_i18n_namespace)
  const resolvedPlaceholder = placeholder ?? t('select')
  const resolvedSearchPlaceholder = searchPlaceholder ?? t('searchPlaceholder')
  const resolvedEmptyMessage = emptyMessage ?? t('noResultsFound')
  // Inside a FormField the trigger is the control its label points at. A
  // combobox is not named by its content, so outside one the caller has to
  // name it.
  const field = useFormFieldControl()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const selectedLabel = options.find((o) => o.value === value)?.label

  const filtered = search
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(search.toLowerCase()) ||
          o.value.toLowerCase().includes(search.toLowerCase()),
      )
    : options

  // Group options if they have group metadata
  const groups = new Map<string, Array<SearchableSelectOption>>()
  for (const opt of filtered) {
    const group = opt.group ?? ''
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(opt)
  }

  useEffect(() => {
    if (open) {
      // Focus the search input when popover opens
      setTimeout(() => inputRef.current?.focus(), 0)
    } else {
      setSearch('')
    }
  }, [open])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          {...field}
          role="combobox"
          aria-expanded={open}
          aria-labelledby={labelledBy}
          aria-label={ariaLabel}
          className={cn(
            'w-full justify-between font-normal',
            !value && 'text-fg-muted',
            className,
          )}
        >
          <span className="truncate">
            {selectedLabel ?? resolvedPlaceholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] p-0"
        align="start"
      >
        <div className="p-2">
          <Input
            ref={inputRef}
            placeholder={resolvedSearchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8"
          />
        </div>
        <div className="max-h-60 overflow-y-auto px-1 pb-1">
          {filtered.length === 0 && (
            <p className="px-3 py-2 text-sm text-fg-muted">
              {resolvedEmptyMessage}
            </p>
          )}
          {[...groups.entries()].map(([group, items]) => (
            <div key={group}>
              {group && (
                <div className="px-3 py-1.5 text-xs font-semibold text-fg-muted uppercase tracking-wider">
                  {group}
                </div>
              )}
              {items.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={cn(
                    'relative flex w-full cursor-pointer select-none items-center rounded-sm px-3 py-1.5 text-sm outline-none',
                    'hover:bg-accent hover:text-fg',
                    value === opt.value && 'bg-accent text-fg',
                  )}
                  onClick={() => {
                    onValueChange(opt.value)
                    setOpen(false)
                  }}
                >
                  <Check
                    className={cn(
                      'mr-2 h-4 w-4',
                      value === opt.value ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  {opt.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
