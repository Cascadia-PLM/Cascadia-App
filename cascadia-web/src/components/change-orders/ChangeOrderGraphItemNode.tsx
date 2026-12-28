// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { Handle, Position } from '@xyflow/react'
import { useTranslation } from 'react-i18next'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import { changeOrderGraphItemNode_i18n_namespace } from './ChangeOrderGraphItemNode.i18n'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils'
import { useLifecycleState } from '@/components/items/StateBadge'
import { ItemLink } from '@/components/items/ItemLink'

interface ChangeOrderGraphItemNodeProps {
  data: {
    itemId: string
    itemNumber: string
    revision: string
    itemType: string
    name: string
    state: string
    isEco?: boolean
    isInEco?: boolean
    changeAction?: string
    designCode?: string
    branchId?: string
  }
}

const actionColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  release: 'success',
  revise: 'default',
  obsolete: 'destructive',
  replace: 'warning',
  add: 'success',
  remove: 'destructive',
  promote: 'warning',
}

export const ChangeOrderGraphItemNode = memo(
  ({ data }: ChangeOrderGraphItemNodeProps) => {
    const { t } = useTranslation(changeOrderGraphItemNode_i18n_namespace)
    const {
      itemId,
      itemNumber,
      revision,
      itemType,
      name,
      state,
      isEco,
      isInEco,
      changeAction,
      designCode,
      branchId,
    } = data

    const stateStyle = useLifecycleState(itemType, state)

    // Determine if this node should be greyed out (not in ECO)
    const isGreyedOut = !isEco && !isInEco

    const typeColors: Record<string, string> = {
      Part: 'bg-accent-soft text-accent-fg',
      Document:
        'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300',
      ChangeOrder: 'bg-warning-soft text-warning-fg',
      Requirement:
        'bg-teal-100 text-teal-700 dark:bg-teal-900 dark:text-teal-300',
    }

    const routeSearch = branchId ? { branch: branchId } : undefined

    // ECO center node styling
    if (isEco) {
      return (
        <div className="px-4 py-3 rounded-lg border-2 shadow-md min-w-[180px] max-w-[240px] bg-warning-soft border-warning transition-all hover:shadow-lg">
          <Handle
            type="source"
            position={Position.Bottom}
            className="!bg-warning"
          />
          <Handle
            type="source"
            position={Position.Left}
            className="!bg-warning"
          />
          <Handle
            type="source"
            position={Position.Right}
            className="!bg-warning"
          />

          <div className="flex items-center justify-between gap-2 mb-2">
            <ItemLink
              itemType={itemType}
              itemId={itemId}
              search={routeSearch}
              className="font-semibold text-sm text-fg hover:text-warning-fg transition-colors"
            >
              {itemNumber}
            </ItemLink>
            <Badge variant="outline" className="text-xs">
              {state}
            </Badge>
          </div>

          {name && (
            <div className="text-xs text-fg-secondary mb-2 line-clamp-2">
              {name}
            </div>
          )}

          <div className="text-xs font-semibold text-warning-fg">
            {t('changeOrder')}
          </div>
        </div>
      )
    }

    // Item node styling - affected items are highlighted, non-affected are greyed out
    return (
      <div
        className={cn(
          'px-3 py-2 rounded-lg border-2 shadow-sm min-w-[160px] max-w-[220px] transition-all hover:shadow-md',
          isGreyedOut
            ? 'bg-surface-muted border-border-strong opacity-60'
            : 'bg-surface border-accent shadow-md',
        )}
      >
        <Handle
          type="target"
          position={Position.Top}
          className={cn('!bg-surface-stronger', isInEco && '!bg-accent')}
        />
        <Handle
          type="source"
          position={Position.Bottom}
          className={cn('!bg-surface-stronger', isInEco && '!bg-accent')}
        />
        <Handle
          type="target"
          position={Position.Left}
          className={cn('!bg-surface-stronger', isInEco && '!bg-accent')}
        />
        <Handle
          type="source"
          position={Position.Right}
          className={cn('!bg-surface-stronger', isInEco && '!bg-accent')}
        />

        {/* Item header */}
        <div className="flex items-center justify-between gap-2 mb-1">
          <ItemLink
            itemType={itemType}
            itemId={itemId}
            search={routeSearch}
            className={cn(
              'font-semibold text-xs transition-colors',
              isGreyedOut
                ? 'text-fg-muted hover:text-fg-secondary'
                : 'text-fg hover:text-accent-fg',
            )}
          >
            {itemNumber}
          </ItemLink>
          <span
            className={cn(
              'text-[10px] px-1 py-0.5 rounded',
              isGreyedOut
                ? 'bg-surface-muted text-fg-subtle'
                : 'bg-surface-strong text-fg-secondary',
            )}
          >
            {formatRevision(revision)}
          </span>
        </div>

        {/* Item name */}
        {name && (
          <div
            className={cn(
              'text-[10px] mb-1 line-clamp-1',
              isGreyedOut ? 'text-fg-subtle' : 'text-fg-secondary',
            )}
          >
            {name}
          </div>
        )}

        {/* Badges row */}
        <div className="flex flex-wrap gap-1">
          <span
            className={cn(
              'text-[10px] px-1.5 py-0.5 rounded',
              isGreyedOut
                ? 'bg-surface-muted text-fg-subtle'
                : typeColors[itemType] || 'bg-surface-muted text-fg-secondary',
            )}
          >
            {itemType}
          </span>
          {!isGreyedOut && (
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded ${stateStyle.className}`}
            >
              {stateStyle.label}
            </span>
          )}
        </div>

        {/* Change action badge - only for affected items */}
        {isInEco && changeAction && (
          <Badge
            variant={actionColors[changeAction] ?? 'secondary'}
            className="text-[10px] mt-1"
          >
            {changeAction}
          </Badge>
        )}

        {/* Design code if from external design */}
        {designCode && !isGreyedOut && (
          <div className="mt-1 text-[10px] text-fg-muted">{designCode}</div>
        )}
      </div>
    )
  },
)

ChangeOrderGraphItemNode.displayName = 'ChangeOrderGraphItemNode'
