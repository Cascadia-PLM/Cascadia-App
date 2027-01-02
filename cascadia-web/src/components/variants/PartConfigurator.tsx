// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Save } from 'lucide-react'
import { makeCodeSchema } from '@cascadia/commons/types/variants'
import { OptionConditionChips } from './OptionConditionChips'
import { partConfigurator_i18n_namespace } from './PartConfigurator.i18n'
import type { ColumnDefinition } from '@/components/bom/BomTreeView'
import type { BOMTreeNode } from '@/components/bom/types'
import type { ReactNode } from 'react'
import type { Make, OptionModel } from '@cascadia/commons/types/variants'
import type { ResolvedBomNode } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'
import { BomTreeView } from '@/components/bom/BomTreeView'
import { StateBadge } from '@/components/items/StateBadge'
import { partVariantResolveQuery } from '@/query'

/**
 * Pick a value per option family and watch the 100 % BOM it resolves to.
 * Selections live in the tab so a make can be loaded into them and the
 * current ones saved as a make.
 */
export function PartConfigurator({
  partId,
  model,
  selections,
  onSelectionsChange,
  branchId,
  makes,
  onSaveAsMake,
  renderActions,
}: {
  partId: string
  model: OptionModel
  selections: Record<string, string>
  onSelectionsChange: (next: Record<string, string>) => void
  branchId?: string
  makes: Array<Make>
  /** Absent when the page is not in edit mode. */
  onSaveAsMake?: (make: Make) => void
  /**
   * More to do with the configuration picked, rendered after the built-in
   * actions. `valid` is the server's verdict on the current selections.
   */
  renderActions?: (state: { valid: boolean }) => ReactNode
}) {
  const { t } = useTranslation(partConfigurator_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const hasSelection = Object.keys(selections).length > 0
  const resolved = useQuery(
    partVariantResolveQuery(partId, selections, branchId, hasSelection),
  )

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [makeCode, setMakeCode] = useState('')
  const [makeName, setMakeName] = useState('')

  const nodes = useMemo<Array<BOMTreeNode>>(() => {
    const toNode = (n: ResolvedBomNode): BOMTreeNode => ({
      itemId: n.itemId,
      masterId: n.masterId,
      itemNumber: n.itemNumber,
      designation: n.designation,
      name: n.name,
      revision: n.revision,
      state: n.state,
      itemType: n.itemType,
      designId: n.designId,
      quantity: n.quantity ?? undefined,
      findNumber: n.findNumber ?? undefined,
      relationshipId: n.relationshipId,
      option: n.admittedBy,
      children: n.children.length ? n.children.map(toNode) : undefined,
    })
    return (resolved.data?.children ?? []).map(toNode)
  }, [resolved.data])

  // Everything open: a resolved BOM is small and the point is to see it.
  const allIds = useMemo(() => {
    const ids = new Set<string>()
    const collect = (list: Array<BOMTreeNode>) => {
      for (const n of list) {
        ids.add(n.itemId)
        if (n.children) collect(n.children)
      }
    }
    collect(nodes)
    return ids
  }, [nodes])
  const expandedNodes = expanded.size > 0 ? expanded : allIds

  const columns: Array<ColumnDefinition> = [
    {
      id: 'item',
      label: tc('item'),
      width: 'flex-[2] min-w-[180px]',
      renderCell: (node) => (
        <span className="font-medium text-fg truncate">
          {node.designation ?? node.itemNumber}
        </span>
      ),
    },
    {
      id: 'name',
      label: tc('name'),
      width: 'flex-[2] min-w-[140px]',
      renderCell: (node) => (
        <span className="truncate text-fg-secondary">{node.name}</span>
      ),
    },
    {
      id: 'qty',
      label: tc('qty'),
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-fg-muted">{node.quantity ?? '—'}</span>
      ),
    },
    {
      id: 'admitted',
      label: t('admittedBy'),
      width: 'w-44 flex-shrink-0',
      renderCell: (node) => (
        <OptionConditionChips
          condition={node.option}
          model={model}
          fixedLabel={t('fixed')}
        />
      ),
    },
    {
      id: 'rev',
      label: tc('revision'),
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-fg-muted">{node.revision}</span>
      ),
    },
    {
      id: 'state',
      label: tc('lifecycleState'),
      width: 'w-24 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <StateBadge
          itemType={node.itemType}
          state={node.state}
          className="text-xs"
        />
      ),
    },
  ]

  const validation = resolved.data?.validation
  const matchingMake = makes.find(
    (m) =>
      m.active &&
      Object.keys(m.selections).length === Object.keys(selections).length &&
      Object.entries(m.selections).every(([k, v]) => selections[k] === v),
  )
  const canSave =
    Boolean(onSaveAsMake) &&
    validation?.valid === true &&
    makeCodeSchema.safeParse(makeCode).success &&
    !makes.some((m) => m.code.toLowerCase() === makeCode.trim().toLowerCase())

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {model.families.map((family) => (
          <div key={family.code}>
            <div className="text-xs text-fg-muted mb-1">
              {family.name}
              {family.required && <span className="text-danger-fg"> *</span>}
            </div>
            <Select
              value={selections[family.code] ?? ''}
              onValueChange={(v) =>
                onSelectionsChange({ ...selections, [family.code]: v })
              }
            >
              <SelectTrigger aria-label={family.name} className="h-8 text-sm">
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
          </div>
        ))}
      </div>

      {validation &&
        (validation.errors.length > 0 || validation.warnings.length > 0) && (
          <ul className="space-y-1">
            {[...validation.errors, ...validation.warnings].map((issue, i) => (
              <li
                key={i}
                className={`flex items-center gap-2 text-sm ${issue.severity === 'error' ? 'text-danger-fg' : 'text-warning-fg'}`}
              >
                <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                {issue.message}
              </li>
            ))}
          </ul>
        )}

      {resolved.data && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
          <Badge variant={validation?.valid ? 'success' : 'warning'}>
            {validation?.valid ? t('validConfiguration') : t('incomplete')}
          </Badge>
          <span>
            {t(
              resolved.data.droppedLines === 1
                ? 'droppedLines_one'
                : 'droppedLines_other',
              { count: resolved.data.droppedLines },
            )}
          </span>
          {matchingMake && (
            <Badge variant="outline" className="font-mono">
              = {matchingMake.code}
            </Badge>
          )}
          {resolved.data.findings.map((f, i) => (
            <span key={i} className="text-warning-fg">
              {f.itemNumber}: {f.message}
            </span>
          ))}
        </div>
      )}

      {hasSelection ? (
        <div className="rounded-md border border-border">
          <BomTreeView
            nodes={nodes}
            expandedNodes={expandedNodes}
            onToggle={(id) =>
              setExpanded((prev) => {
                const next = new Set(prev.size > 0 ? prev : allIds)
                if (next.has(id)) next.delete(id)
                else next.add(id)
                return next
              })
            }
            layout="grid"
            columns={columns}
            readOnly
          />
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{t('selectOptionsHint')}</p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        {onSaveAsMake && (
          <>
            <div>
              <div className="text-xs text-fg-muted mb-1">
                {t('executionCode')}
              </div>
              <Input
                className="h-8 w-28 text-sm font-mono"
                placeholder="MK1"
                value={makeCode}
                onChange={(e) => setMakeCode(e.target.value)}
              />
            </div>
            <div>
              <div className="text-xs text-fg-muted mb-1">{tc('name')}</div>
              <Input
                className="h-8 w-40 text-sm"
                placeholder={t('namePlaceholder')}
                value={makeName}
                onChange={(e) => setMakeName(e.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canSave}
              onClick={() => {
                onSaveAsMake({
                  code: makeCode.trim().toUpperCase(),
                  name: makeName.trim(),
                  selections,
                  active: true,
                })
                setMakeCode('')
                setMakeName('')
              }}
            >
              <Save className="h-4 w-4 mr-1" />
              {t('saveAsExecution')}
            </Button>
          </>
        )}
        {renderActions?.({ valid: validation?.valid === true })}
      </div>
    </div>
  )
}
