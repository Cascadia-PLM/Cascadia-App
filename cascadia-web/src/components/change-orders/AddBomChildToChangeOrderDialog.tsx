// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Info, Link2, Search } from 'lucide-react'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { Badge } from '@/components/ui/Badge'
import { isValidQuantity } from '@/components/items/bom-quantity'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { itemTextSearchQuery } from '@/query/options/item-search'
import { cn } from '@/utils'
import { StateBadge } from '@/components/items/StateBadge'

type DesignScope = 'current' | 'library'

interface EnrichedItem {
  id: string
  itemNumber: string
  revision: string
  itemType: string
  name: string
  state: string
  designId?: string | null
  designCode?: string | null
  designName?: string | null
  isExternal?: boolean
}

interface AddBomChildToChangeOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  ecoId: string
  parentItemId: string
  parentItemNumber: string
  currentDesignId: string
  currentDesignCode: string
  /** The change order's branch in that design, once it has one. */
  branchId?: string | null
  onSuccess: () => void
}

export function AddBomChildToChangeOrderDialog({
  open,
  onOpenChange,
  ecoId: changeOrderId,
  parentItemId,
  parentItemNumber,
  currentDesignId,
  currentDesignCode,
  branchId,
  onSuccess,
}: AddBomChildToChangeOrderDialogProps) {
  const { handleError } = useErrorHandler()
  const [designScope, setDesignScope] = useState<DesignScope>('current')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedItem, setSelectedItem] = useState<EnrichedItem | null>(null)
  const [quantity, setQuantity] = useState('1')
  const [findNumber, setFindNumber] = useState('')
  const [loading, setLoading] = useState(false)

  // One request per typing pause, keyed on the settled term
  const debouncedQuery = useDebouncedValue(searchQuery)
  const { data: matches = [], isFetching: searching } = useQuery(
    itemTextSearchQuery<EnrichedItem>(
      {
        q: debouncedQuery,
        types: ['Part'],
        designScope,
        contextDesignId: currentDesignId,
        branchId: branchId ?? undefined,
      },
      debouncedQuery.length >= 2,
    ),
  )
  // An assembly cannot be its own child
  const searchResults = matches.filter((item) => item.id !== parentItemId)

  // Reset state when dialog opens
  useEffect(() => {
    if (open) {
      setDesignScope('current')
      setSearchQuery('')
      setSelectedItem(null)
      setQuantity('1')
      setFindNumber('')
    }
  }, [open])

  const quantityInvalid = !isValidQuantity(quantity)

  const handleAdd = async () => {
    if (!selectedItem || quantityInvalid) return

    setLoading(true)
    try {
      await apiFetch(`/api/v1/change-orders/${changeOrderId}/bom-changes`, {
        method: 'POST',
        body: JSON.stringify({
          parentItemId,
          childItemId: selectedItem.id,
          // parseFloat, not parseInt — BOM quantities are decimals ("2.5")
          quantity: parseFloat(quantity),
          findNumber: findNumber ? parseInt(findNumber) : undefined,
          action: 'add',
        }),
      })

      onSuccess()
      onOpenChange(false)
    } catch (error) {
      handleError(error, { title: 'Failed to add BOM relationship' })
    } finally {
      setLoading(false)
    }
  }

  const scopeOptions: Array<{ value: DesignScope; label: string }> = [
    { value: 'current', label: 'This Design' },
    { value: 'library', label: 'Libraries' },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto auto-hide-scroll">
        <DialogHeader>
          <DialogTitle>Add BOM Child</DialogTitle>
          <DialogDescription>
            Add a child part to{' '}
            <span className="font-medium">{parentItemNumber}</span> in{' '}
            <span className="font-medium">{currentDesignCode}</span> through
            this ECO
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* ECO BOM Change Info Banner */}
          <div className="flex gap-3 p-3 bg-accent-soft border border-accent rounded-lg">
            <Info className="h-5 w-5 text-accent-fg flex-shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-accent-fg">BOM Change via ECO</p>
              <p className="text-accent-fg mt-0.5">
                This BOM change will be tracked by the ECO. The child part will{' '}
                <strong>not</strong> be automatically added as an affected item
                - only the parent's BOM is being modified.
              </p>
            </div>
          </div>

          {/* Source Selector */}
          <div>
            <Label className="text-sm font-medium mb-2 block">Source</Label>
            <div className="flex gap-1 p-1 bg-surface-muted rounded-lg">
              {scopeOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setDesignScope(option.value)}
                  className={cn(
                    'flex-1 px-3 py-1.5 text-sm font-medium rounded-md transition-colors',
                    designScope === option.value
                      ? 'bg-surface text-fg shadow-sm'
                      : 'text-fg-secondary hover:text-fg',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search Input */}
          <div>
            <Label>Search Parts</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-subtle" />
              <Input
                type="text"
                placeholder="Search by part number or name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {/* Search Results */}
          <div className="border border-border-strong rounded-lg max-h-48 overflow-y-auto auto-hide-scroll">
            {searching ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                Searching...
              </div>
            ) : searchQuery.length < 2 ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                Type at least 2 characters to search
              </div>
            ) : searchResults.length === 0 ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                No parts found matching "{searchQuery}"
              </div>
            ) : (
              <div className="divide-y divide-border">
                {searchResults.map((item) => {
                  const isSelected = selectedItem?.id === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className={cn(
                        'w-full px-4 py-3 text-left hover:bg-surface-muted transition-colors',
                        isSelected && 'bg-accent-soft',
                      )}
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <div
                          className={cn(
                            'flex-shrink-0 w-4 h-4 rounded-full border flex items-center justify-center',
                            isSelected ? 'border-fg' : 'border-border-strong',
                          )}
                        >
                          {isSelected && (
                            <div className="w-2 h-2 rounded-full bg-surface-inverse" />
                          )}
                        </div>
                        <span className="font-medium text-sm text-fg">
                          {item.itemNumber}
                        </span>
                        <Badge variant="outline" className="text-xs">
                          {formatRevision(item.revision)}
                        </Badge>
                        <StateBadge
                          itemType={item.itemType}
                          state={item.state}
                          className="text-xs"
                        />
                        {/* External design badge */}
                        {item.isExternal && item.designCode && (
                          <Badge
                            variant="outline"
                            className="text-xs text-warning-fg border-warning-border"
                          >
                            <Link2 className="h-3 w-3 mr-1" />
                            {item.designCode}
                          </Badge>
                        )}
                      </div>
                      {item.name && (
                        <p className="text-sm text-fg-secondary mt-1 ml-6">
                          {item.name}
                        </p>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* BOM Fields */}
          {selectedItem && (
            <div className="grid grid-cols-2 gap-4 pt-2 border-t">
              <div>
                <Label>Quantity</Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="1"
                  className={cn(
                    quantityInvalid &&
                      'border-danger focus-visible:ring-danger',
                  )}
                />
                {quantityInvalid && (
                  <p className="mt-1 text-xs text-danger-fg">
                    A BOM line needs a decimal quantity, e.g. 4 or 2.5
                  </p>
                )}
              </div>
              <div>
                <Label>Find Number</Label>
                <Input
                  type="number"
                  min="1"
                  value={findNumber}
                  onChange={(e) => setFindNumber(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleAdd}
            disabled={!selectedItem || quantityInvalid || loading}
          >
            {loading ? 'Adding...' : 'Add to BOM'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
