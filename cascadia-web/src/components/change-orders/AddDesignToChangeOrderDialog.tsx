// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { Box, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { addDesignToChangeOrderDialog_i18n_namespace } from './AddDesignToChangeOrderDialog.i18n'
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
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface Design {
  id: string
  code: string
  name: string
  programId: string
  programName?: string
  designType: 'Engineering' | 'Library'
  phase: string
}

interface AddDesignToChangeOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  changeOrderId: string
  changeOrderNumber?: string
  existingDesignIds: Array<string>
  onSuccess: () => void
}

export function AddDesignToChangeOrderDialog({
  open,
  onOpenChange,
  changeOrderId,
  changeOrderNumber,
  existingDesignIds,
  onSuccess,
}: AddDesignToChangeOrderDialogProps) {
  const { t } = useTranslation(addDesignToChangeOrderDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { alert } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const [searchQuery, setSearchQuery] = useState('')
  const [allDesigns, setAllDesigns] = useState<Array<Design>>([])
  const [selectedDesigns, setSelectedDesigns] = useState<Array<Design>>([])
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(false)

  // Fetch all accessible designs
  const fetchDesigns = async () => {
    setFetching(true)
    try {
      const response = await fetch('/api/v1/designs')
      if (response.ok) {
        const data = await response.json()
        // Filter out designs already added to this ECO
        const availableDesigns = (data.data?.designs ?? []).filter(
          (design: Design) => !existingDesignIds.includes(design.id),
        )
        setAllDesigns(availableDesigns)
      }
    } catch {
      // Fetch failed silently
    } finally {
      setFetching(false)
    }
  }

  // Load designs when dialog opens
  useEffect(() => {
    if (open) {
      fetchDesigns()
      setSelectedDesigns([])
      setSearchQuery('')
    }
  }, [open, existingDesignIds.join(',')])

  const toggleDesignSelection = (design: Design) => {
    setSelectedDesigns((prev) => {
      const isSelected = prev.some((d) => d.id === design.id)
      if (isSelected) {
        return prev.filter((d) => d.id !== design.id)
      } else {
        return [...prev, design]
      }
    })
  }

  const handleAdd = async () => {
    if (selectedDesigns.length === 0) return

    setLoading(true)
    try {
      // Add each selected design to the ECO
      const results = await Promise.allSettled(
        selectedDesigns.map((design) =>
          fetch(`/api/v1/change-orders/${changeOrderId}/designs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ designId: design.id }),
          }),
        ),
      )

      const successCount = results.filter(
        (r) => r.status === 'fulfilled',
      ).length
      const failedCount = results.filter((r) => r.status === 'rejected').length

      if (failedCount > 0) {
        alert({
          title: t('partialSuccess'),
          description: t('partialDescription', {
            success: successCount,
            failed: failedCount,
          }),
          variant: 'default',
        })
      }

      if (successCount > 0) {
        onSuccess()
        onOpenChange(false)
      }
    } catch (error) {
      handleError(error, { title: t('addFailed') })
    } finally {
      setLoading(false)
    }
  }

  let addButtonLabel: string = tc('add')
  if (selectedDesigns.length > 0) {
    addButtonLabel = t('addCount', { count: selectedDesigns.length })
  }
  if (loading) {
    addButtonLabel = tc('adding')
  }

  // Filter designs based on search query
  const filteredDesigns = searchQuery
    ? allDesigns.filter(
        (design) =>
          design.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
          design.name.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : allDesigns

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto auto-hide-scroll">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description', {
              number: changeOrderNumber
                ? t('numberSuffix', { number: changeOrderNumber })
                : '',
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Search Input */}
          <div>
            <Label>{t('searchDesigns')}</Label>
            <Input
              type="text"
              placeholder={t('searchByCodeOrName')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Selected Designs */}
          {selectedDesigns.length > 0 && (
            <div className="p-3 bg-accent-soft rounded-lg">
              <Label className="text-xs text-accent-fg">
                {tc('selected', { count: selectedDesigns.length })}
              </Label>
              <div className="flex flex-wrap gap-2 mt-2">
                {selectedDesigns.map((design) => (
                  <Badge
                    key={design.id}
                    variant="default"
                    className="cursor-pointer hover:bg-accent"
                    onClick={() => toggleDesignSelection(design)}
                  >
                    {design.code} &times;
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Design List */}
          <div className="border border-border-strong rounded-lg max-h-60 overflow-y-auto auto-hide-scroll">
            {fetching ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                {t('loadingDesigns')}
              </div>
            ) : filteredDesigns.length === 0 ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                {allDesigns.length === 0
                  ? t('noDesignsAvailable')
                  : t('noDesignsMatchSearch')}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredDesigns.map((design) => {
                  const isSelected = selectedDesigns.some(
                    (d) => d.id === design.id,
                  )
                  return (
                    <button
                      key={design.id}
                      type="button"
                      onClick={() => toggleDesignSelection(design)}
                      className={`w-full px-4 py-3 text-left hover:bg-surface-muted transition-colors ${
                        isSelected ? 'bg-accent-soft' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex-shrink-0 w-5 h-5 rounded border flex items-center justify-center ${
                            isSelected
                              ? 'bg-accent border-accent'
                              : 'border-border-strong'
                          }`}
                        >
                          {isSelected && (
                            <Check className="h-3 w-3 text-white" />
                          )}
                        </div>
                        <Box className="h-4 w-4 text-fg-subtle flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm text-fg">
                              {design.code}
                            </span>
                            <Badge variant="outline" className="text-xs">
                              {design.designType}
                            </Badge>
                            <Badge
                              variant={
                                design.phase === 'Production'
                                  ? 'default'
                                  : 'secondary'
                              }
                              className="text-xs"
                            >
                              {design.phase}
                            </Badge>
                          </div>
                          <p className="text-sm text-fg-secondary truncate">
                            {design.name}
                          </p>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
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
            disabled={selectedDesigns.length === 0 || loading}
          >
            {addButtonLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
