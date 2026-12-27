// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'


import { useState } from 'react'
import {
  sameUserMetadata,
  userMetadataOf,
} from '@cascadia/commons/items/relationships/metadata'
import { editRelationshipDialog_i18n_namespace } from './EditRelationshipDialog.i18n'
import type {
  Make,
  OptionCondition,
  OptionModel,
} from '@cascadia/commons/types/variants'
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
import { AttributesEditor } from '@/components/items/AttributesEditor'
import { BOM_RELATIONSHIP_TYPE } from '@/components/items/bom-target-scope'
import { isValidQuantity } from '@/components/items/bom-quantity'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'
import { useInvalidateResources } from '@/query'
import { cn } from '@/utils'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'

/** The line being edited — the columns `PUT /relationships/:id` can change. */
export interface EditableRelationship {
  id: string
  relationshipType: string
  quantity: string | null
  referenceDesignator: string | null
  findNumber: number | null
  /**
   * The edge's `metadata` column as read. Only its caller-owned keys are shown
   * and sent; the server keeps its own (a trace link's affirmation).
   */
  metadata?: Record<string, unknown> | null
  /** Product variants: shown here, edited from the row's option icon. */
  option?: OptionCondition | null
  targetMakeCode?: string | null
  targetItem: {
    itemNumber: string
    name?: string | null
    makes?: Array<Make> | null
  }
}

interface EditRelationshipDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  relationship: EditableRelationship
  /** For labelling the option chips; the parent part's model. */
  optionModel?: OptionModel | null
  onSuccess?: () => void
}

/**
 * Edit the line properties of an existing relationship — quantity, reference
 * designator, find number, custom attributes (the edge's `metadata`) — via
 * `PUT /api/v1/relationships/:id`. Before this
 * existed the only way to correct a quantity was deleting the line and
 * re-adding it, which is a structural change, not a correction.
 *
 * Mount fresh per edit (`{editing && <EditRelationshipDialog …>}`) so the
 * fields initialise from the row being edited.
 */
export function EditRelationshipDialog({
  open,
  onOpenChange,
  relationship,
  optionModel,
  onSuccess,
}: EditRelationshipDialogProps) {
  const { t } = useTranslation(editRelationshipDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [quantity, setQuantity] = useState(relationship.quantity ?? '')
  const [referenceDesignator, setReferenceDesignator] = useState(
    relationship.referenceDesignator ?? '',
  )
  const [findNumber, setFindNumber] = useState(
    relationship.findNumber !== null ? String(relationship.findNumber) : '',
  )
  const [saving, setSaving] = useState(false)
  const [targetMakeCode, setTargetMakeCode] = useState(
    relationship.targetMakeCode ?? '__none__',
  )
  const [metadata, setMetadata] = useState<Record<string, unknown>>(
    () => userMetadataOf(relationship.metadata) ?? {},
  )

  const isBom = relationship.relationshipType === BOM_RELATIONSHIP_TYPE
  // A BOM line requires a quantity; on any line, a non-empty value must be a
  // decimal the numeric column can hold.
  const quantityInvalid = isBom
    ? !isValidQuantity(quantity)
    : quantity.trim() !== '' && !isValidQuantity(quantity)

  const handleSave = async () => {
    if (quantityInvalid) return

    setSaving(true)
    try {
      await apiFetch(`/api/v1/relationships/${relationship.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          quantity: quantity.trim() || null,
          referenceDesignator: referenceDesignator.trim() || null,
          findNumber: findNumber ? parseInt(findNumber, 10) : null,
          targetMakeCode: targetMakeCode === '__none__' ? null : targetMakeCode,
          // Replaced whole server-side, so only sent when edited: a save of
          // the quantity must not overwrite attributes changed meanwhile.
          ...(sameUserMetadata(relationship.metadata, metadata)
            ? {}
            : {
                metadata: Object.keys(metadata).length > 0 ? metadata : null,
              }),
        }),
      })
      await invalidate('relationships')
      onOpenChange(false)
      onSuccess?.()
    } catch (error) {
      handleError(error, { title: t('saveFailed') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t('title', { type: relationship.relationshipType })}
          </DialogTitle>
          <DialogDescription>
            {relationship.targetItem.itemNumber}
            {relationship.targetItem.name
              ? ` — ${relationship.targetItem.name}`
              : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <Label htmlFor="edit-rel-quantity">
              {isBom ? t('quantity') : t('quantityOptional')}
            </Label>
            <Input
              id="edit-rel-quantity"
              type="text"
              inputMode="decimal"
              placeholder="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={cn(
                quantityInvalid && 'border-danger focus-visible:ring-danger',
              )}
            />
            {quantityInvalid && (
              <p className="mt-1 text-xs text-danger-fg">
                {isBom ? t('bomQuantityHelp') : t('quantityHelp')}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="edit-rel-refdes">{t('refDesignator')}</Label>
            <Input
              id="edit-rel-refdes"
              type="text"
              placeholder="R1, C1"
              value={referenceDesignator}
              onChange={(e) => setReferenceDesignator(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="edit-rel-findnum">{t('findNumber')}</Label>
            <Input
              id="edit-rel-findnum"
              type="number"
              placeholder="1"
              value={findNumber}
              onChange={(e) => setFindNumber(e.target.value)}
            />
          </div>
        </div>

        {isBom && (relationship.targetItem.makes?.length ?? 0) > 0 && (
          <div>
            <Label htmlFor="edit-rel-execution">{t('targetExecution')}</Label>
            <Select value={targetMakeCode} onValueChange={setTargetMakeCode}>
              <SelectTrigger id="edit-rel-execution">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('unspecified')}</SelectItem>
                {relationship.targetItem.makes
                  ?.filter((make) => make.active)
                  .map((make) => (
                    <SelectItem key={make.code} value={make.code}>
                      {make.code}
                      {make.name ? ` — ${make.name}` : ''}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-fg-muted">
              {t('targetExecutionHelp')}
            </p>
          </div>
        )}

        {relationship.option && (
          <div className="text-sm">
            <span className="text-fg-muted mr-2">{t('optionCondition')}</span>
            <OptionConditionChips
              condition={relationship.option}
              model={optionModel}
            />
            <p className="mt-1 text-xs text-fg-muted">{t('optionHelp')}</p>
          </div>
        )}

        <AttributesEditor
          value={metadata}
          onChange={setMetadata}
          disabled={saving}
          emptyMessage={t('emptyAttributes')}
          compact
        />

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
            onClick={handleSave}
            disabled={saving || quantityInvalid}
          >
            {saving ? tc('saving') : tc('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
