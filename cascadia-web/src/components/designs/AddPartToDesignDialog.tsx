// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { addPartToDesignDialog_i18n_namespace } from './AddPartToDesignDialog.i18n'
import { AddPartChoice } from './AddPartChoice'
import { CreatePartInDesignForm } from './CreatePartInDesignForm'
import type { AddPartStep } from './AddPartChoice'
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
import { Badge } from '@/components/ui/Badge'
import { Checkbox } from '@/components/ui/Checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'
import {
  designBranchesQuery,
  designListQuery,
  itemSearchQuery,
  itemTextSearchQuery,
  programListQuery,
  useResourceMutation,
} from '@/query'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { StateBadge } from '@/components/items/StateBadge'

interface Item {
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

interface DesignOption {
  id: string
  name: string
  code: string
}

interface BranchOption {
  id: string
  name: string
}

interface AddPartToDesignDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  designId: string
  designCode: string
  designName: string
  /** The branch the design page is viewing; undefined is main. */
  branchId?: string
  onSuccess?: () => void
}

/**
 * The dialog opens on a choice — make a new part here, or bring in one that
 * exists — and each choice is its own step. 'existing' is the original
 * dialog: usage copy or cross-design reference of a part from the library or
 * another design. 'create' is the part form cut down to a top-level part's
 * essentials.
 */
export function AddPartToDesignDialog({
  open,
  onOpenChange,
  designId,
  designCode,
  designName,
  branchId,
  onSuccess,
}: AddPartToDesignDialogProps) {
  const { t } = useTranslation(addPartToDesignDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { alert } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const [step, setStep] = useState<AddPartStep>('choose')
  // The use-existing step's reads are gated on being in it: a visit that
  // ends in "Create New" should not list fifty parts on the way.
  const existing = open && step === 'existing'
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedItems, setSelectedItems] = useState<Array<Item>>([])

  // Add mode: usage_copy (default) or cross_design_ref
  const [addMode, setAddMode] = useState<'usage_copy' | 'cross_design_ref'>(
    'usage_copy',
  )

  // Suffix checkbox state
  const [suffixItemNumbers, setSuffixItemNumbers] = useState(false)

  // Breadcrumb state
  const [selectedProgramId, setSelectedProgramId] = useState('')
  const [selectedDesignId, setSelectedDesignId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')

  // The three breadcrumb lists, each enabled by the one above it.
  const { data: programs = [] } = useQuery({
    ...programListQuery(),
    enabled: existing,
  })
  const { data: designs = [] } = useQuery({
    ...designListQuery<DesignOption>(selectedProgramId || undefined),
    enabled: existing && Boolean(selectedProgramId),
  })
  const { data: branches = [] } = useQuery(
    designBranchesQuery<BranchOption>(
      selectedDesignId,
      true,
      existing && Boolean(selectedDesignId),
    ),
  )

  // Which designs the search is confined to, following the breadcrumb: a
  // chosen design narrows to itself, a chosen program to everything under it.
  const scope = selectedDesignId
    ? { designScope: 'current' as const, contextDesignId: selectedDesignId }
    : selectedProgramId && designs.length > 0
      ? { designIds: designs.map((d) => d.id).join(',') }
      : {}

  // An empty box lists parts by type; typing switches to the ranked text
  // search. The endpoint serves one or the other, so exactly one is enabled.
  const debouncedQuery = useDebouncedValue(searchQuery.trim())
  const { data: partsByType = [], isFetching: listing } = useQuery(
    itemSearchQuery<Item>(
      { itemType: 'Part', limit: 50, branchId, ...scope },
      existing && !debouncedQuery,
    ),
  )
  const { data: partsByText = [], isFetching: textSearching } = useQuery(
    itemTextSearchQuery<Item>(
      { q: debouncedQuery, types: ['Part'], limit: 50, branchId, ...scope },
      existing && Boolean(debouncedQuery),
    ),
  )
  const searching = debouncedQuery ? textSearching : listing

  // A part already in this design is not a candidate for adding to it.
  const searchResults = (debouncedQuery ? partsByText : partsByType).filter(
    (item) => item.designId !== designId,
  )

  // Start every visit from a clean form, on the choice.
  useEffect(() => {
    if (open) {
      setStep('choose')
      setSelectedItems([])
      setSearchQuery('')
      setAddMode('usage_copy')
      setSuffixItemNumbers(false)
      setSelectedProgramId('')
      setSelectedDesignId('')
      setSelectedBranchId('')
    }
  }, [open])

  // A narrower breadcrumb level cannot outlive the choice above it.
  useEffect(() => {
    setSelectedDesignId('')
    setSelectedBranchId('')
  }, [selectedProgramId])

  useEffect(() => {
    setSelectedBranchId('')
  }, [selectedDesignId])

  const toggleItemSelection = (item: Item) => {
    setSelectedItems((prev) => {
      const isSelected = prev.some((i) => i.id === item.id)
      if (isSelected) {
        return prev.filter((i) => i.id !== item.id)
      } else {
        return [...prev, item]
      }
    })
  }

  // One POST per selected part, with partial-success reporting. One after
  // another, because a copy brings its whole subtree along: of two parts that
  // share a child, the second is to use the copy the first made of it, and the
  // server refuses the later of two requests that make the same one at once.
  // Resolves (rather than rejects) on a partial failure so the successful
  // writes still get invalidated; only a total failure rejects, since there
  // is then nothing new in the cache to refresh.
  const addParts = useResourceMutation({
    mutationFn: async (items: Array<Item>) => {
      let successCount = 0
      // Each refusal as the server gave it, against the part it is about
      const failures: Array<{ item: string; reason: unknown }> = []
      for (const item of items) {
        try {
          await apiFetch(`/api/v1/designs/${designId}/items`, {
            method: 'POST',
            body: JSON.stringify({
              itemId: item.id,
              mode: addMode,
              branchId,
              suffixItemNumber:
                addMode === 'usage_copy'
                  ? suffixItemNumbers || undefined
                  : undefined,
            }),
          })
          successCount++
        } catch (reason) {
          failures.push({ item: item.itemNumber, reason })
        }
      }

      if (successCount === 0) {
        throw failures[0]?.reason ?? new Error(t('failedToAddParts'))
      }

      return { successCount, failures }
    },
    invalidates: ['designs'],
    onSuccess: ({ successCount, failures }) => {
      if (failures.length > 0) {
        const reasons = failures.map(
          ({ item, reason }) =>
            `${item}: ${reason instanceof Error ? reason.message : t('failedToAdd')}`,
        )
        alert({
          title: t('partialSuccess'),
          description: t('partialSuccessDescription', {
            success: successCount,
            failed: failures.length,
            reasons: reasons.join(' '),
          }),
          variant: 'default',
        })
      }
      onSuccess?.()
      onOpenChange(false)
    },
    onError: (error: unknown) => {
      handleError(error, { title: t('failedToAddParts') })
    },
  })

  const handleAdd = () => {
    if (selectedItems.length === 0) return
    addParts.mutate(selectedItems)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto auto-hide-scroll">
        <DialogHeader>
          <DialogTitle>
            {step === 'choose'
              ? t('addPart')
              : step === 'create'
                ? t('newPart')
                : t('addPartsToDesign')}
          </DialogTitle>
          <DialogDescription>
            {step === 'choose'
              ? t('chooseDescription', { design: designName })
              : step === 'create'
                ? t('createDescriptionStep', { design: designName })
                : addMode === 'usage_copy'
                  ? t('usageCopyStep', { design: designName })
                  : t('referenceStep', { design: designName })}
          </DialogDescription>
        </DialogHeader>

        {step === 'choose' && (
          <AddPartChoice
            createDescription={t('createDescription', { code: designCode })}
            existingDescription={t('existingDescription')}
            onCreateNew={() => setStep('create')}
            onUseExisting={() => setStep('existing')}
          />
        )}

        {step === 'create' && (
          <CreatePartInDesignForm
            designId={designId}
            designCode={designCode}
            branchId={branchId}
            onBack={() => setStep('choose')}
            onCreated={() => {
              onSuccess?.()
              onOpenChange(false)
            }}
          />
        )}

        {step === 'existing' && (
          <div className="space-y-4">
            {/* Mode Toggle */}
            <div className="flex rounded-lg border border-border-strong overflow-hidden">
              <button
                type="button"
                className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors ${
                  addMode === 'usage_copy'
                    ? 'bg-surface-inverse text-fg-inverse'
                    : 'bg-surface text-fg-secondary hover:bg-surface-muted'
                }`}
                onClick={() => setAddMode('usage_copy')}
              >
                {t('usageCopy')}
              </button>
              <button
                type="button"
                className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors border-l border-border-strong ${
                  addMode === 'cross_design_ref'
                    ? 'bg-surface-inverse text-fg-inverse'
                    : 'bg-surface text-fg-secondary hover:bg-surface-muted'
                }`}
                onClick={() => setAddMode('cross_design_ref')}
              >
                {t('crossDesignRef')}
              </button>
            </div>

            {/* Breadcrumb Filters */}
            <div className="flex items-center gap-1.5">
              <Select
                value={selectedProgramId || '__all__'}
                onValueChange={(v) =>
                  setSelectedProgramId(v === '__all__' ? '' : v)
                }
              >
                <SelectTrigger
                  aria-label={t('program')}
                  className="h-8 text-xs flex-1"
                >
                  <SelectValue placeholder={t('allPrograms')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">{t('allPrograms')}</SelectItem>
                  {programs.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <ChevronRight className="h-4 w-4 text-fg-subtle flex-shrink-0" />

              <Select
                value={selectedDesignId || '__all__'}
                onValueChange={(v) =>
                  setSelectedDesignId(v === '__all__' ? '' : v)
                }
                disabled={!selectedProgramId}
              >
                <SelectTrigger
                  aria-label={t('design')}
                  className="h-8 text-xs flex-1"
                >
                  <SelectValue placeholder={t('allDesigns')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">{t('allDesigns')}</SelectItem>
                  {designs.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <ChevronRight className="h-4 w-4 text-fg-subtle flex-shrink-0" />

              <Select
                value={selectedBranchId || '__all__'}
                onValueChange={(v) =>
                  setSelectedBranchId(v === '__all__' ? '' : v)
                }
                disabled={!selectedDesignId}
              >
                <SelectTrigger
                  aria-label={tc('branch')}
                  className="h-8 text-xs flex-1"
                >
                  <SelectValue placeholder={t('allBranches')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">{t('allBranches')}</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Search Input */}
            <div>
              <Label>{t('searchParts')}</Label>
              <Input
                type="text"
                placeholder={t('searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {/* Selected Items */}
            {selectedItems.length > 0 && (
              <div className="p-3 bg-accent-soft rounded-lg">
                <Label className="text-xs text-accent-fg">
                  {tc('selected', { count: selectedItems.length })}
                </Label>
                <div className="flex flex-wrap gap-2 mt-2">
                  {selectedItems.map((item) => (
                    <Badge
                      key={item.id}
                      variant="default"
                      className="cursor-pointer hover:bg-accent"
                      onClick={() => toggleItemSelection(item)}
                    >
                      {item.itemNumber} &times;
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Search Results */}
            <div className="border border-border-strong rounded-lg max-h-60 overflow-y-auto auto-hide-scroll">
              {searching ? (
                <div className="p-4 text-center text-sm text-fg-muted">
                  {tc('searching')}
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-4 text-center text-sm text-fg-muted">
                  {t('noParts')}
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {searchResults.map((item) => {
                    const isSelected = selectedItems.some(
                      (i) => i.id === item.id,
                    )
                    return (
                      <label
                        key={item.id}
                        className={`flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-surface-muted transition-colors ${
                          isSelected ? 'bg-accent-soft' : ''
                        }`}
                      >
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleItemSelection(item)}
                          className="mt-0.5"
                        />
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm text-fg">
                              {item.itemNumber}
                            </span>
                            <Badge variant="outline" className="text-xs">
                              {item.revision}
                            </Badge>
                            <StateBadge
                              itemType={item.itemType}
                              state={item.state}
                              className="text-xs"
                            />
                            {item.designCode && (
                              <Badge
                                variant="outline"
                                className="text-xs text-accent-fg border-accent"
                              >
                                {item.designCode}
                              </Badge>
                            )}
                            {item.designId &&
                              item.designId !== designId &&
                              !item.designCode && (
                                <Badge
                                  variant="outline"
                                  className="text-xs text-warning-fg"
                                >
                                  {t('assignedElsewhere')}
                                </Badge>
                              )}
                          </div>
                          {item.name && (
                            <p className="text-sm text-fg-secondary mt-1">
                              {item.name}
                            </p>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Suffix Item Numbers Checkbox (only for usage copy mode) */}
            {addMode === 'usage_copy' && (
              <>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="suffixItemNumbers"
                    checked={suffixItemNumbers}
                    onCheckedChange={(checked) =>
                      setSuffixItemNumbers(checked as boolean)
                    }
                  />
                  <Label
                    htmlFor="suffixItemNumbers"
                    className="text-sm font-normal cursor-pointer"
                  >
                    {t('suffixItemNumbers')}
                  </Label>
                </div>
                {suffixItemNumbers && designCode && (
                  <p className="text-xs text-fg-muted ml-6">
                    e.g., PN-000001-{designCode}
                  </p>
                )}
              </>
            )}

            {/* Cross-design reference info */}
            {addMode === 'cross_design_ref' && (
              <p className="text-xs text-fg-muted">{t('crossDesignInfo')}</p>
            )}
          </div>
        )}

        {step === 'choose' && (
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {tc('cancel')}
            </Button>
          </DialogFooter>
        )}

        {step === 'existing' && (
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="mr-auto"
              onClick={() => setStep('choose')}
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              {tc('back')}
            </Button>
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
              disabled={selectedItems.length === 0 || addParts.isPending}
            >
              {addParts.isPending
                ? tc('adding')
                : selectedItems.length > 0
                  ? t('addCount', { count: selectedItems.length })
                  : tc('add')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
