// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { formatPartDesignation } from '@cascadia/commons/types/variants'
import { makesEditor_i18n_namespace } from './MakesEditor.i18n'
import type { Make, OptionModel } from '@cascadia/commons/types/variants'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

/**
 * The part's named makes: a code, a name, one selection per family, and an
 * active flag. Pure over `value`/`onChange`; the tab saves.
 */
export function MakesEditor({
  model,
  value,
  onChange,
  isEditing,
  onLoad,
  itemNumber,
  revision,
}: {
  model: OptionModel
  value: Array<Make>
  onChange: (next: Array<Make>) => void
  isEditing: boolean
  /** Load a make's selections into the configurator, when one is mounted. */
  onLoad?: (make: Make) => void
  itemNumber: string
  revision?: string
}) {
  const { t } = useTranslation(makesEditor_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const update = (index: number, patch: Partial<Make>) =>
    onChange(value.map((m, i) => (i === index ? { ...m, ...patch } : m)))

  const setSelection = (index: number, family: string, code: string) => {
    const make = value[index]
    if (!make) return
    update(index, { selections: { ...make.selections, [family]: code } })
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">{tc('executions')}</h4>
        {isEditing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onChange([
                ...value,
                {
                  code: `MK${value.length + 1}`,
                  name: '',
                  selections: {},
                  active: true,
                },
              ])
            }
          >
            <Plus className="h-4 w-4 mr-1" />
            {t('execution')}
          </Button>
        )}
      </div>
      {value.length === 0 && (
        <p className="text-sm text-fg-muted">{t('noExecutions')}</p>
      )}
      {value.map((make, index) => (
        <div
          key={index}
          className="rounded-md border border-border p-3 grid grid-cols-[6rem_1fr_auto] gap-3 items-start"
        >
          <div className="space-y-2">
            {isEditing ? (
              <Input
                className="h-8 text-sm font-mono"
                value={make.code}
                onChange={(e) => update(index, { code: e.target.value })}
              />
            ) : (
              <Badge variant="default" className="font-mono">
                {make.code}
              </Badge>
            )}
            <div className="text-[11px] font-mono text-fg-muted">
              {formatPartDesignation({
                itemNumber,
                revision,
                makeCode: make.code,
              })}
            </div>
            <label className="flex items-center gap-1.5 text-xs">
              <Checkbox
                checked={make.active}
                disabled={!isEditing}
                onCheckedChange={(checked) =>
                  update(index, { active: checked === true })
                }
              />
              {tc('active')}
            </label>
          </div>
          <div className="space-y-2">
            {isEditing ? (
              <Input
                className="h-8 text-sm"
                placeholder={t('namePlaceholder')}
                value={make.name}
                onChange={(e) => update(index, { name: e.target.value })}
              />
            ) : (
              <div className="text-sm">{make.name || '—'}</div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {model.families.map((family) => (
                <div key={family.code} className="text-xs">
                  <div className="text-fg-muted mb-0.5">{family.name}</div>
                  {isEditing ? (
                    <Select
                      value={make.selections[family.code] ?? ''}
                      onValueChange={(v) => setSelection(index, family.code, v)}
                    >
                      <SelectTrigger
                        aria-label={family.name}
                        className="h-8 text-sm"
                      >
                        <SelectValue placeholder={tc('select')} />
                      </SelectTrigger>
                      <SelectContent>
                        {family.values.map((v) => (
                          <SelectItem key={v.code} value={v.code}>
                            {v.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="text-sm">
                      {family.values.find(
                        (v) => v.code === make.selections[family.code],
                      )?.label ?? (
                        <span className="text-warning-fg">
                          {t('notSelected')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            {onLoad && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!make.active}
                onClick={() => onLoad(make)}
              >
                {tc('load')}
              </Button>
            )}
            {isEditing && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 self-end"
                aria-label={t('removeExecution')}
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-4 w-4 text-danger-fg" />
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
