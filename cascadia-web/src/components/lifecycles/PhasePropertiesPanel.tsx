// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { RevisionSchemeSelector } from './RevisionSchemeSelector'
import { phasePropertiesPanel_i18n_namespace } from './PhasePropertiesPanel.i18n'
import type {
  LifecyclePhaseConfig,
  RevisionScheme,
} from '@cascadia/commons/types/lifecycle'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

interface PhasePropertiesPanelProps {
  phase: LifecyclePhaseConfig
  onUpdate: (phase: LifecyclePhaseConfig) => void
  onDelete: (phaseId: string) => void
  onClose: () => void
}

const colorOptions = [
  { value: 'gray', class: 'bg-surface-stronger' },
  { value: 'blue', class: 'bg-accent-soft' },
  { value: 'green', class: 'bg-success-border' },
  { value: 'yellow', class: 'bg-warning-border' },
  { value: 'orange', class: 'bg-warning-border' },
  { value: 'red', class: 'bg-danger-border' },
  { value: 'purple', class: 'bg-purple-400' },
  { value: 'cyan', class: 'bg-accent-soft' },
]

export function PhasePropertiesPanel({
  phase,
  onUpdate,
  onDelete,
  onClose,
}: PhasePropertiesPanelProps) {
  const { t } = useTranslation(phasePropertiesPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const colorLabel = (value: string): string => {
    switch (value) {
      case 'blue':
        return tc('blue')
      case 'green':
        return tc('green')
      case 'yellow':
        return tc('yellow')
      case 'red':
        return tc('red')
      case 'purple':
        return tc('purple')
      case 'gray':
        return tc('gray')
      case 'orange':
        return tc('orange')
      case 'cyan':
        return tc('cyan')
      default:
        return value
    }
  }
  const handleChange = (updates: Partial<LifecyclePhaseConfig>) => {
    onUpdate({ ...phase, ...updates })
  }

  return (
    <Card className="w-80 shadow-lg">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">{t('phaseProperties')}</CardTitle>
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
        {/* Phase Name */}
        <div className="space-y-1.5">
          <Label htmlFor="phaseName" className="text-xs">
            {tc('name')}
          </Label>
          <Input
            id="phaseName"
            value={phase.name}
            onChange={(e) => handleChange({ name: e.target.value })}
            className="h-8 text-sm"
            placeholder={t('namePlaceholder')}
          />
        </div>

        {/* Color */}
        <div className="space-y-1.5">
          <Label className="text-xs">{tc('color')}</Label>
          <Select
            value={phase.color || 'gray'}
            onValueChange={(value) => handleChange({ color: value })}
          >
            <SelectTrigger aria-label={tc('color')} className="h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {colorOptions.map((color) => (
                <SelectItem key={color.value} value={color.value}>
                  <div className="flex items-center gap-2">
                    <div className={`w-3 h-3 rounded-full ${color.class}`} />
                    {colorLabel(color.value)}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Order */}
        <div className="space-y-1.5">
          <Label htmlFor="phaseOrder" className="text-xs">
            {tc('order')}
          </Label>
          <Input
            id="phaseOrder"
            type="number"
            value={phase.order}
            onChange={(e) =>
              handleChange({ order: parseInt(e.target.value) || 0 })
            }
            className="h-8 text-sm"
            min={0}
          />
        </div>

        {/* Revision Scheme */}
        <RevisionSchemeSelector
          value={phase.revisionScheme}
          onChange={(scheme: RevisionScheme) =>
            handleChange({ revisionScheme: scheme })
          }
        />

        {/* Reset Revision on Entry */}
        <div className="space-y-2">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={phase.resetRevisionOnEntry || false}
              onChange={(e) =>
                handleChange({ resetRevisionOnEntry: e.target.checked })
              }
              className="rounded border-border-strong"
            />
            <span className="text-sm text-fg-secondary">
              {t('resetRevisionOnEntry')}
            </span>
          </label>
          <p className="text-xs text-fg-muted">{t('resetRevisionHelp')}</p>
        </div>

        {/* Delete Phase */}
        <div className="pt-2 border-t">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="w-full"
            onClick={() => onDelete(phase.id)}
          >
            {t('deletePhase')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
