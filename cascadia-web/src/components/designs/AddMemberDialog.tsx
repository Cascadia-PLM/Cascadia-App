// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Package, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { addMemberDialog_i18n_namespace } from './AddMemberDialog.i18n'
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
import { Badge } from '@/components/ui/Badge'
import { RadioGroup, RadioGroupItem } from '@/components/ui/RadioGroup'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'
import { designListQuery, useResourceMutation } from '@/query'
import { cn } from '@/utils'

interface DesignOption {
  id: string
  code: string
  name: string
  designType: string
  parentDesignId: string | null
}

interface AddMemberDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  familyDesignId: string
  familyDesignCode: string
  programId: string | null
  existingMemberIds: Array<string>
  onSuccess: () => void
}

export function AddMemberDialog({
  open,
  onOpenChange,
  familyDesignId,
  familyDesignCode,
  programId,
  existingMemberIds,
  onSuccess,
}: AddMemberDialogProps) {
  const { t } = useTranslation(addMemberDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError } = useErrorHandler()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedDesignId, setSelectedDesignId] = useState<string | null>(null)

  const { data: designs = [], isPending: searching } = useQuery({
    ...designListQuery<DesignOption>(programId ?? undefined),
    enabled: open,
  })

  // Eligible members are standalone engineering designs in the same program
  // that are not already members, and never the family itself.
  const availableDesigns = designs.filter(
    (d) =>
      d.designType === 'Engineering' &&
      d.parentDesignId === null &&
      !existingMemberIds.includes(d.id) &&
      d.id !== familyDesignId,
  )

  // Reset state when dialog opens
  useEffect(() => {
    if (open) {
      setSearchQuery('')
      setSelectedDesignId(null)
    }
  }, [open])

  // Filter designs based on search query
  const filteredDesigns = availableDesigns.filter(
    (d) =>
      d.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.name.toLowerCase().includes(searchQuery.toLowerCase()),
  )

  const addMember = useResourceMutation({
    mutationFn: (designId: string) =>
      apiFetch(`/api/v1/designs/${familyDesignId}/members`, {
        method: 'POST',
        body: JSON.stringify({ designId }),
      }),
    invalidates: ['designs'],
    onSuccess: () => {
      onSuccess()
      onOpenChange(false)
    },
    onError: (error: Error) => {
      handleError(error, { title: t('addFailed') })
    },
  })

  const handleAdd = () => {
    if (!selectedDesignId) return
    addMember.mutate(selectedDesignId)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto auto-hide-scroll">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description', { code: familyDesignCode })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Search Input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-subtle" />
            <Input
              type="text"
              placeholder={t('searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          {/* Design List */}
          <div className="border border-border-strong rounded-lg max-h-64 overflow-y-auto auto-hide-scroll">
            {searching ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                {t('loading')}
              </div>
            ) : filteredDesigns.length === 0 ? (
              <div className="p-4 text-center text-sm text-fg-muted">
                {searchQuery
                  ? t('noMatching', { query: searchQuery })
                  : t('noEligible')}
              </div>
            ) : (
              <RadioGroup
                value={selectedDesignId || ''}
                onValueChange={setSelectedDesignId}
                className="divide-y divide-border"
              >
                {filteredDesigns.map((design) => {
                  const isSelected = selectedDesignId === design.id
                  return (
                    <label
                      key={design.id}
                      className={cn(
                        'flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-surface-muted transition-colors',
                        isSelected && 'bg-accent-soft',
                      )}
                    >
                      <RadioGroupItem value={design.id} className="mt-0.5" />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4 text-accent-fg" />
                          <span className="font-medium text-sm text-fg">
                            {design.code}
                          </span>
                          <Badge variant="secondary" className="text-xs">
                            {design.designType}
                          </Badge>
                        </div>
                        {design.name && (
                          <p className="text-sm text-fg-secondary mt-1">
                            {design.name}
                          </p>
                        )}
                      </div>
                    </label>
                  )
                })}
              </RadioGroup>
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
            disabled={!selectedDesignId || addMember.isPending}
          >
            {addMember.isPending ? tc('adding') : t('addToFamily')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
