// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { breadcrumbDropdown_i18n_namespace } from './BreadcrumbDropdown.i18n'
import type { BreadcrumbDropdownProps } from './breadcrumb-types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/Popover'

const INITIAL_VISIBLE_COUNT = 5

/**
 * BreadcrumbDropdown - A searchable dropdown for selecting programs or designs in breadcrumbs.
 * Supports grouped items for the design dropdown (regular designs vs libraries).
 * Shows a search input and limits initial display to 5 items per group.
 */
export function BreadcrumbDropdown({
  type,
  items,
  selectedId,
  onSelect,
  placeholder,
}: BreadcrumbDropdownProps) {
  const { t } = useTranslation(breadcrumbDropdown_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [expandedRegular, setExpandedRegular] = useState(false)
  const [expandedLibrary, setExpandedLibrary] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const selectedItem = items.find((item) => item.id === selectedId)

  // For design dropdown, separate regular designs from libraries
  const regularItems =
    type === 'design'
      ? items.filter((item) => item.designType !== 'Library')
      : items
  const libraryItems =
    type === 'design'
      ? items.filter((item) => item.designType === 'Library')
      : []

  // Filter items based on search query
  const query = search.toLowerCase().trim()
  const isSearching = query.length > 0

  const filteredRegular = useMemo(
    () =>
      isSearching
        ? regularItems.filter(
            (item) =>
              item.code.toLowerCase().includes(query) ||
              item.name.toLowerCase().includes(query),
          )
        : regularItems,
    [regularItems, query, isSearching],
  )

  const filteredLibrary = useMemo(
    () =>
      isSearching
        ? libraryItems.filter(
            (item) =>
              item.code.toLowerCase().includes(query) ||
              item.name.toLowerCase().includes(query),
          )
        : libraryItems,
    [libraryItems, query, isSearching],
  )

  // Determine visible items (no cap when searching or expanded)
  const visibleRegular =
    isSearching || expandedRegular
      ? filteredRegular
      : filteredRegular.slice(0, INITIAL_VISIBLE_COUNT)
  const visibleLibrary =
    isSearching || expandedLibrary
      ? filteredLibrary
      : filteredLibrary.slice(0, INITIAL_VISIBLE_COUNT)

  const hasMoreRegular =
    !isSearching &&
    !expandedRegular &&
    filteredRegular.length > INITIAL_VISIBLE_COUNT
  const hasMoreLibrary =
    !isSearching &&
    !expandedLibrary &&
    filteredLibrary.length > INITIAL_VISIBLE_COUNT

  const noResults =
    isSearching && filteredRegular.length === 0 && filteredLibrary.length === 0

  // Reset state when popover closes
  useEffect(() => {
    if (!open) {
      setSearch('')
      setExpandedRegular(false)
      setExpandedLibrary(false)
    }
  }, [open])

  // Auto-focus search input when popover opens
  useEffect(() => {
    if (open) {
      // Small delay to let the popover render
      const timer = setTimeout(() => inputRef.current?.focus(), 0)
      return () => clearTimeout(timer)
    }
  }, [open])

  const handleSelect = (id: string) => {
    onSelect(id)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="flex items-center gap-1 text-fg-secondary hover:text-fg transition-colors outline-none">
        <span className={selectedItem ? 'font-medium text-fg' : ''}>
          {selectedItem ? selectedItem.code : placeholder}
        </span>
        <ChevronDown className="h-4 w-4" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        {/* Search input */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
          <Search className="h-4 w-4 text-fg-subtle shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder={tc('searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 text-sm bg-transparent outline-none placeholder:text-fg-subtle text-fg"
          />
        </div>

        {/* Scrollable item list */}
        <div className="max-h-64 overflow-y-auto py-1">
          {/* Clear selection item */}
          {!isSearching && (
            <>
              <button
                type="button"
                onClick={() => handleSelect('')}
                className="w-full text-left px-3 py-1.5 text-sm text-fg-muted hover:bg-surface-muted cursor-pointer"
              >
                {placeholder}
              </button>
              {(visibleRegular.length > 0 || visibleLibrary.length > 0) && (
                <div className="mx-3 my-1 border-t border-border" />
              )}
            </>
          )}

          {/* Regular items */}
          {visibleRegular.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => handleSelect(item.id)}
              className="w-full text-left px-3 py-1.5 text-sm hover:bg-surface-muted cursor-pointer flex items-center"
            >
              <span className="font-medium">{item.code}</span>
              <span className="ml-2 text-fg-muted truncate">{item.name}</span>
            </button>
          ))}

          {/* Show all button for regular items */}
          {hasMoreRegular && (
            <button
              type="button"
              onClick={() => setExpandedRegular(true)}
              className="w-full text-left px-3 py-1.5 text-xs text-accent-fg hover:bg-surface-muted cursor-pointer"
            >
              {t('showAllItems', { count: filteredRegular.length })}
            </button>
          )}

          {/* Library section */}
          {(visibleLibrary.length > 0 || hasMoreLibrary) && (
            <>
              <div className="mx-3 my-1 border-t border-border" />
              <div className="px-3 py-1 text-xs font-medium text-fg-muted">
                {tc('designLibraries')}
              </div>
              {visibleLibrary.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => handleSelect(item.id)}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-surface-muted cursor-pointer flex items-center"
                >
                  <span className="font-medium">{item.code}</span>
                  <span className="ml-2 text-fg-muted truncate">
                    {item.name}
                  </span>
                </button>
              ))}

              {/* Show all button for library items */}
              {hasMoreLibrary && (
                <button
                  type="button"
                  onClick={() => setExpandedLibrary(true)}
                  className="w-full text-left px-3 py-1.5 text-xs text-accent-fg hover:bg-surface-muted cursor-pointer"
                >
                  {t('showAllLibraries', { count: filteredLibrary.length })}
                </button>
              )}
            </>
          )}

          {/* No results message */}
          {noResults && (
            <div className="px-3 py-3 text-sm text-fg-subtle text-center">
              {tc('noResultsFound')}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
