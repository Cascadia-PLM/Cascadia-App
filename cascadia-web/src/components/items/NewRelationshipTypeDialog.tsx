// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'


import { useState } from 'react'
import { Link2 } from 'lucide-react'
import {
  catalogEntriesFrom,
  catalogEntry,
} from '@cascadia/commons/items/relationships/catalog'
import { newRelationshipTypeDialog_i18n_namespace } from './NewRelationshipTypeDialog.i18n'
import type { TargetItem } from '@/components/items/bom-target-scope'
import { common_i18n_namespace } from '@/i18n/common.i18n'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import {
  BOM_RELATIONSHIP_TYPE,
  BomScopeNotice,
  useRelationshipTargets,
} from '@/components/items/bom-target-scope'
import {
  DEFAULT_BOM_QUANTITY,
  isValidQuantity,
} from '@/components/items/bom-quantity'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'
import { useInvalidateResources } from '@/query'
import { getItemTypeOptions } from '@/items/item-type-ui'
import {
  useEnabledItemTypeOptions,
  useItemTypeEnabled,
} from '@/hooks/useFeatureModules'
import { StateBadge } from '@/components/items/StateBadge'
import { cn } from '@/utils'

interface NewRelationshipTypeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemId: string
  /** The source item's type: decides which cataloged edges are offered. */
  itemType?: string
  /** The branch the item is on; undefined is main. */
  branchId?: string
  onSuccess: () => void
}

// Common relationship type suggestions, offered after the cataloged types
// the source item may be the source of. A cataloged type fixes the target
// item types and its direction, so a trace claim cannot be stored backwards.
const RELATIONSHIP_TYPE_SUGGESTIONS = [
  'BOM',
  'Child Part',
  'Parent Part',
  'Related Part',
  'Superseded By',
  'Supersedes',
  'Affected Item',
  'Affected By',
  'Deliverable',
  'Dependency',
  'Reference',
  'Attachment',
  'Software',
]

export function NewRelationshipTypeDialog({
  open,
  onOpenChange,
  itemId,
  itemType: sourceItemType,
  branchId,
  onSuccess,
}: NewRelationshipTypeDialogProps) {
  const { t } = useTranslation(newRelationshipTypeDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [relationshipType, setRelationshipType] = useState('')
  const [customType, setCustomType] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [itemType, setItemType] = useState('Part')
  const itemTypeEnabled = useItemTypeEnabled()
  // A cataloged type is offered only if it can point at something this
  // deployment has: "Satisfies" runs Part → Requirement, and without the
  // Requirements module there is no requirement to pick.
  const catalogSuggestions = (
    sourceItemType ? catalogEntriesFrom(sourceItemType) : []
  ).filter((entry) => entry.targetTypes.some(itemTypeEnabled))
  const genericSuggestions = RELATIONSHIP_TYPE_SUGGESTIONS.filter(
    (type) => !catalogSuggestions.some((entry) => entry.value === type),
  )
  const [selectedItem, setSelectedItem] = useState<TargetItem | null>(null)
  const [quantity, setQuantity] = useState('')
  const [referenceDesignator, setReferenceDesignator] = useState('')
  const [findNumber, setFindNumber] = useState('')
  const [loading, setLoading] = useState(false)

  const finalType =
    relationshipType === 'custom' ? customType : relationshipType

  // Under BOM this is the source item's design plus the libraries —
  // including when the user reaches BOM by typing it as a custom type
  const {
    scope: bomScope,
    candidates,
    loading: searching,
  } = useRelationshipTargets({
    itemId,
    relationshipType: finalType,
    itemType,
    search: searchQuery,
    branchId,
  })

  // The type decides what may be picked, so crossing into or out of BOM drops
  // a pick made under the old rules — otherwise a part from another design,
  // chosen while the type was "Reference", could be submitted as a BOM line
  const applyType = (nextRelationshipType: string, nextCustomType: string) => {
    const nextFinal =
      nextRelationshipType === 'custom' ? nextCustomType : nextRelationshipType
    if ((nextFinal === BOM_RELATIONSHIP_TYPE) !== bomScope.active) {
      setSelectedItem(null)
    }
    // A cataloged type names what it may point at; a pick made under a type
    // that allowed something else must not be submitted under this one.
    const nextEntry = catalogEntry(nextFinal)
    if (nextEntry && !nextEntry.targetTypes.includes(itemType)) {
      setItemType(nextEntry.targetTypes[0] ?? 'Part')
      setSelectedItem(null)
    }
    // A BOM line requires a quantity, so entering BOM fills the default in as
    // a real value — the placeholder `1` used to submit as null.
    if (nextFinal === BOM_RELATIONSHIP_TYPE && quantity.trim() === '') {
      setQuantity(DEFAULT_BOM_QUANTITY)
    }
    setRelationshipType(nextRelationshipType)
    setCustomType(nextCustomType)
  }

  const isBom = finalType === BOM_RELATIONSHIP_TYPE
  const catalogedType = catalogEntry(finalType)
  const itemTypeOptions = useEnabledItemTypeOptions(getItemTypeOptions())
  const targetTypeOptions = catalogedType
    ? itemTypeOptions.filter((option) =>
        catalogedType.targetTypes.includes(option.value),
      )
    : itemTypeOptions
  const quantityInvalid = isBom
    ? !isValidQuantity(quantity)
    : quantity.trim() !== '' && !isValidQuantity(quantity)

  const handleAdd = async () => {
    if (!selectedItem || quantityInvalid) return

    if (!finalType) {
      showError(t('specifyType'))
      return
    }

    setLoading(true)
    try {
      await apiFetch(`/api/v1/items/${itemId}/relationships`, {
        method: 'POST',
        // Omitted rather than null. The route's body schema takes these as
        // optional — absent is "not given" — and rejects an explicit null,
        // so sending one made every add with an empty reference designator or
        // find number (the ordinary case) answer 400. `undefined` is dropped
        // by JSON.stringify, which is exactly the shape the schema wants.
        body: JSON.stringify({
          targetId: selectedItem.id,
          relationshipType: finalType,
          quantity: quantity.trim() || undefined,
          referenceDesignator: referenceDesignator || undefined,
          findNumber: findNumber ? parseInt(findNumber) : undefined,
        }),
      })

      await invalidate('relationships')
      onSuccess()
      // Reset form
      setRelationshipType('')
      setCustomType('')
      setSelectedItem(null)
      setQuantity('')
      setReferenceDesignator('')
      setFindNumber('')
    } catch (error) {
      handleError(error, { title: t('addFailed') })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto auto-hide-scroll">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Relationship Type Selection */}
          <div>
            <Label>{t('relationshipType')}</Label>
            <Select
              value={relationshipType}
              onValueChange={(value) => applyType(value, customType)}
            >
              <SelectTrigger aria-label={t('relationshipType')}>
                <SelectValue placeholder={t('selectOrCreate')} />
              </SelectTrigger>
              <SelectContent>
                {catalogSuggestions.map((entry) => (
                  <SelectItem key={entry.value} value={entry.value}>
                    {entry.label}{' '}
                    <span className="text-fg-muted">({entry.value})</span>
                  </SelectItem>
                ))}
                {genericSuggestions.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type}
                  </SelectItem>
                ))}
                <SelectItem value="custom">{t('customType')}</SelectItem>
              </SelectContent>
            </Select>
            {catalogedType && (
              <p className="mt-1 text-xs text-fg-muted">
                {catalogedType.description}. Runs{' '}
                {catalogedType.sourceTypes.filter(itemTypeEnabled).join(', ')} →{' '}
                {catalogedType.targetTypes.filter(itemTypeEnabled).join(', ')}.
              </p>
            )}
          </div>

          {/* Custom Type Input */}
          {relationshipType === 'custom' && (
            <div>
              <Label htmlFor="customType">{t('customRelationshipType')}</Label>
              <Input
                id="customType"
                type="text"
                placeholder={t('customPlaceholder')}
                value={customType}
                onChange={(e) => applyType(relationshipType, e.target.value)}
              />
            </div>
          )}

          {/* Item Type Selection — fixed to Part while BOM confines the picker */}
          {bomScope.active ? (
            <BomScopeNotice scope={bomScope} />
          ) : (
            <div>
              <Label>{t('targetItemType')}</Label>
              <Select value={itemType} onValueChange={setItemType}>
                <SelectTrigger aria-label={t('targetItemType')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targetTypeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Search Input */}
          <div>
            <Label>{t('searchItems')}</Label>
            <Input
              type="text"
              placeholder={t('searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Search Results */}
          <div className="border border-border-strong rounded-lg max-h-60 overflow-y-auto auto-hide-scroll">
            {searching ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                {tc('searching')}
              </div>
            ) : candidates.length === 0 ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                {t('noItems')}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {candidates.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className={`w-full px-4 py-3 text-left hover:bg-surface-muted transition-colors ${
                      selectedItem?.id === item.id ? 'bg-accent-soft' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm text-fg">
                        {item.itemNumber}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        {item.revision}
                      </Badge>
                      <StateBadge
                        itemType={itemType}
                        state={item.state}
                        className="text-xs"
                      />
                      {/* Marks the library hits apart from this design's own */}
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
                      <p className="text-sm text-fg-secondary mt-1">
                        {item.name}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Relationship Details */}
          {selectedItem && (
            <div className="space-y-3 p-4 bg-surface-muted rounded-lg">
              <h4 className="font-medium text-sm">
                {isBom
                  ? t('relationshipDetails')
                  : t('relationshipDetailsOptional')}
              </h4>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label htmlFor="quantity">
                    {isBom ? `${t('quantity')}${t('required')}` : t('quantity')}
                  </Label>
                  <Input
                    id="quantity"
                    type="text"
                    inputMode="decimal"
                    placeholder="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className={cn(
                      quantityInvalid &&
                        'border-danger focus-visible:ring-danger',
                    )}
                  />
                  {quantityInvalid && (
                    <p className="mt-1 text-xs text-danger-fg">
                      {isBom ? t('bomQuantityHelp') : t('quantityHelp')}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="refDes">{t('refDesignator')}</Label>
                  <Input
                    id="refDes"
                    type="text"
                    placeholder="R1, C1"
                    value={referenceDesignator}
                    onChange={(e) => setReferenceDesignator(e.target.value)}
                  />
                </div>

                <div>
                  <Label htmlFor="findNum">{t('findNumber')}</Label>
                  <Input
                    id="findNum"
                    type="number"
                    placeholder="1"
                    value={findNumber}
                    onChange={(e) => setFindNumber(e.target.value)}
                  />
                </div>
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
            {tc('cancel')}
          </Button>
          <Button
            type="button"
            onClick={handleAdd}
            disabled={
              !selectedItem ||
              !relationshipType ||
              (relationshipType === 'custom' && !customType) ||
              quantityInvalid ||
              loading
            }
          >
            {loading ? tc('adding') : t('addRelationship')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
