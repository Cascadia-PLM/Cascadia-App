// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { instanceTransitionPropertiesPanel_i18n_namespace } from './InstanceTransitionPropertiesPanel.i18n'
import type { InstanceTransition } from '@cascadia/commons/lifecycles/types'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface InstanceTransitionPropertiesPanelProps {
  transition: InstanceTransition
  onUpdate: (transition: InstanceTransition) => void
  onDelete: (transitionId: string) => void
  onClose: () => void
  readOnly?: boolean
}

export function InstanceTransitionPropertiesPanel({
  transition,
  onUpdate,
  onDelete,
  onClose,
  readOnly = false,
}: InstanceTransitionPropertiesPanelProps) {
  const { t } = useTranslation(instanceTransitionPropertiesPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const handleChange = (updates: Partial<InstanceTransition>) => {
    onUpdate({ ...transition, ...updates })
  }

  return (
    <Card className="w-80 shadow-lg">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">{t('title')}</CardTitle>
          <Button
            aria-label={tc('close')}
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-6 w-6"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Transition Name */}
        <div className="space-y-1.5">
          <Label htmlFor="transitionName" className="text-xs">
            {tc('name')}
          </Label>
          <Input
            id="transitionName"
            value={transition.name}
            onChange={(e) => handleChange({ name: e.target.value })}
            className="h-8 text-sm"
            placeholder={t('namePlaceholder')}
            disabled={readOnly}
          />
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <Label htmlFor="transitionDescription" className="text-xs">
            {tc('description')}
          </Label>
          <textarea
            id="transitionDescription"
            value={transition.description || ''}
            onChange={(e) => handleChange({ description: e.target.value })}
            className="w-full h-16 px-3 py-2 text-sm rounded-md border border-border-strong bg-surface resize-none disabled:opacity-50"
            placeholder={t('descriptionPlaceholder')}
            disabled={readOnly}
          />
        </div>

        {/* Minimum approvals (WI-4.2) — enforced by the server: the
            transition is blocked until this many distinct users have an
            active approved vote at the source state. Composes with any
            named approvers configured on the source state. */}
        <div className="space-y-1.5">
          <Label htmlFor="requiredApprovals" className="text-xs">
            {t('requiredApprovals')}
          </Label>
          <Input
            id="requiredApprovals"
            type="number"
            min={0}
            value={transition.approvalRequirement?.requiredCount ?? 0}
            onChange={(e) => {
              const count = Math.max(
                0,
                Number.parseInt(e.target.value, 10) || 0,
              )
              handleChange({
                approvalRequirement:
                  count > 0 ? { requiredCount: count } : undefined,
              })
            }}
            className="h-8 text-sm"
            disabled={readOnly}
          />
          <p className="text-xs text-fg-muted">{t('requiredApprovalsHelp')}</p>
        </div>

        {/* Info about instance-level limitations */}
        <div className="p-2 bg-surface-muted rounded-md">
          <p className="text-xs text-fg-secondary">{t('adHocInfo')}</p>
        </div>

        {/* Delete button */}
        {!readOnly && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => onDelete(transition.id)}
            className="w-full"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {t('deleteTransition')}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
