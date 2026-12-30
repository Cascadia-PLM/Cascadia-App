// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link2, Loader2, Search, Trash2, Variable } from 'lucide-react'
import type { StepContentBlock } from '@/items/types/work-instruction'
import { NativeSelect } from '@/components/ui/NativeSelect'
import { Button, Input } from '@/components/ui'
import { entityQuery, entitySubQuery, itemTextSearchQuery } from '@/query'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'

interface PartSearchResult {
  id: string
  itemNumber: string
  name?: string
  revision: string
}

interface ResolvableAttribute {
  path: string
  label: string
  value: string | null
}

interface ParametricBlockEditorProps {
  block: StepContentBlock
  workInstructionId: string
  /** The branch the instruction is edited on, whose own parts are on offer. */
  branchId?: string | null
  onUpdate: (block: StepContentBlock) => void
  onDelete: () => void
  onError?: (error: Error) => void
}

export function ParametricBlockEditor({
  block,
  workInstructionId: _workInstructionId,
  branchId,
  onUpdate,
  onDelete,
  onError: _onError,
}: ParametricBlockEditorProps) {
  const [partSearch, setPartSearch] = useState('')
  // The part the user just picked, before the block's own partId query has
  // caught up — so the field shows the choice immediately.
  const [justPicked, setJustPicked] = useState<PartSearchResult | null>(null)

  const { data: boundPart } = useQuery(
    entityQuery<PartSearchResult>(
      'parts',
      block.partId ?? '',
      'part',
      Boolean(block.partId),
    ),
  )
  const selectedPart = block.partId ? (boundPart ?? justPicked) : null

  const { data: attributes = [], isFetching: loadingAttrs } = useQuery({
    ...entitySubQuery<ResolvableAttribute>(
      'parts',
      block.partId ?? '',
      'resolvable-attributes',
      'attributes',
    ),
    enabled: Boolean(block.partId),
  })

  const resolvedPreview =
    block.partId && block.attributePath
      ? (attributes.find((a) => a.path === block.attributePath)?.value ?? null)
      : null

  // Keyed on the settled term, so typing costs one request per pause and a
  // repeated term resolves from cache.
  const debouncedSearch = useDebouncedValue(partSearch)
  const { data: searchResults = [], isFetching: searching } = useQuery(
    itemTextSearchQuery<PartSearchResult>(
      {
        q: debouncedSearch,
        types: ['Part'],
        limit: 10,
        branchId: branchId ?? undefined,
      },
      debouncedSearch.length >= 2,
    ),
  )

  const handleSelectPart = (part: PartSearchResult) => {
    setJustPicked(part)
    setPartSearch('')
    onUpdate({
      ...block,
      partId: part.id,
      attributePath: undefined,
    })
  }

  const handleSelectAttribute = (path: string) => {
    onUpdate({ ...block, attributePath: path })
  }

  return (
    <div className="relative group border rounded-lg p-4 bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-700">
      <div className="flex items-center gap-2 mb-3">
        <Variable className="h-4 w-4 text-purple-600 dark:text-purple-400" />
        <span className="text-sm font-medium text-purple-700 dark:text-purple-300">
          Parametric Value
        </span>
      </div>

      {/* Part selection */}
      <div className="space-y-3">
        <div>
          <label className="text-xs font-medium text-fg-secondary mb-1 block">
            Part
          </label>
          {selectedPart ? (
            <div className="flex items-center gap-2 p-2 bg-surface rounded border">
              <Link2 className="h-4 w-4 text-purple-500" />
              <span className="font-medium text-sm">
                {selectedPart.itemNumber}
              </span>
              <span className="text-sm text-fg-muted">{selectedPart.name}</span>
              <span className="text-xs text-fg-subtle">
                Rev {selectedPart.revision}
              </span>
              <Button
                aria-label="Delete"
                variant="ghost"
                size="icon"
                className="h-6 w-6 ml-auto"
                onClick={() => {
                  setJustPicked(null)
                  onUpdate({
                    ...block,
                    partId: undefined,
                    attributePath: undefined,
                  })
                }}
              >
                <Trash2 className="h-3 w-3 text-danger-fg" />
              </Button>
            </div>
          ) : (
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-fg-subtle" />
              <Input
                value={partSearch}
                onChange={(e) => setPartSearch(e.target.value)}
                placeholder="Search for a part..."
                className="pl-8"
              />
              {searching && (
                <Loader2 className="absolute right-2 top-2.5 h-4 w-4 animate-spin text-fg-subtle" />
              )}
              {searchResults.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-surface border rounded-lg shadow-lg max-h-48 overflow-auto">
                  {searchResults.map((part) => (
                    <button
                      key={part.id}
                      className="w-full text-left px-3 py-2 hover:bg-surface-muted text-sm"
                      onClick={() => handleSelectPart(part)}
                    >
                      <span className="font-medium">{part.itemNumber}</span>
                      {part.name && (
                        <span className="text-fg-muted ml-2">{part.name}</span>
                      )}
                      <span className="text-xs text-fg-subtle ml-2">
                        Rev {part.revision}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Attribute selection */}
        {block.partId && (
          <div>
            <label className="text-xs font-medium text-fg-secondary mb-1 block">
              Attribute
            </label>
            {loadingAttrs ? (
              <div className="flex items-center gap-2 text-sm text-fg-muted">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading attributes...
              </div>
            ) : (
              <NativeSelect
                aria-label="Attribute"
                className="w-full"
                value={block.attributePath || ''}
                onChange={(e) => handleSelectAttribute(e.target.value)}
              >
                <option value="">Select an attribute...</option>
                {attributes.map((attr) => (
                  <option key={attr.path} value={attr.path}>
                    {attr.label}
                    {attr.value != null ? ` (${attr.value})` : ''}
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>
        )}

        {/* Label & Unit */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-fg-secondary mb-1 block">
              Label (optional)
            </label>
            <Input
              value={block.label || ''}
              onChange={(e) => onUpdate({ ...block, label: e.target.value })}
              placeholder="e.g., Weight"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-fg-secondary mb-1 block">
              Unit (optional)
            </label>
            <Input
              value={block.unit || ''}
              onChange={(e) => onUpdate({ ...block, unit: e.target.value })}
              placeholder="e.g., kg"
            />
          </div>
        </div>

        {/* Fallback */}
        <div>
          <label className="text-xs font-medium text-fg-secondary mb-1 block">
            Fallback value (shown when part unavailable)
          </label>
          <Input
            value={block.fallbackValue || ''}
            onChange={(e) =>
              onUpdate({ ...block, fallbackValue: e.target.value })
            }
            placeholder="e.g., N/A"
          />
        </div>

        {/* Live preview */}
        {block.partId && block.attributePath && (
          <div className="mt-2 p-3 bg-surface rounded border">
            <span className="text-xs text-fg-muted block mb-1">Preview</span>
            <div className="flex items-center gap-2">
              {block.label && (
                <span className="text-sm font-medium text-purple-700 dark:text-purple-300">
                  {block.label}:
                </span>
              )}
              <span className="text-lg font-semibold text-purple-900 dark:text-purple-100">
                {resolvedPreview ?? block.fallbackValue ?? '—'}
              </span>
              {block.unit && (
                <span className="text-sm text-purple-600 dark:text-purple-400">
                  {block.unit}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <Button
        aria-label="Delete"
        variant="ghost"
        size="icon"
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6"
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4 text-danger-fg" />
      </Button>
    </div>
  )
}
