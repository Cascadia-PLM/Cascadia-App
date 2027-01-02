// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Handle, Position } from '@xyflow/react'
import { Link } from '@tanstack/react-router'
import {
  Box,
  Factory,
  FileText,
  FlaskConical,
  ListChecks,
  Minus,
  Plus,
  RefreshCw,
  Settings,
  Wrench,
} from 'lucide-react'
import { threadNodeDiff_i18n_namespace } from './ThreadNodeDiff.i18n'
import { flipPosition } from './ThreadNode'
import {
  THREAD_HANDLE_SOURCE,
  THREAD_HANDLE_SOURCE_ALT,
  THREAD_HANDLE_TARGET,
  THREAD_HANDLE_TARGET_ALT,
} from './swimLaneLayout'
import type { NodeProps } from '@xyflow/react'
import type { LucideIcon } from 'lucide-react'
import type { ThreadNodeDiff as ThreadNodeDiffData } from '@cascadia/commons/thread/types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'
import { useLifecycleState } from '@/components/items/StateBadge'
import { getItemDetailRoutePattern } from '@/items/item-type-ui'

interface ThreadNodeDiffProps {
  data: ThreadNodeDiffData & { onClick?: () => void }
  sourcePosition?: NodeProps['sourcePosition']
  targetPosition?: NodeProps['targetPosition']
}

const itemTypeIcons: Record<string, LucideIcon> = {
  Part: Box,
  Document: FileText,
  ChangeOrder: Settings,
  Requirement: ListChecks,
  Task: ListChecks,
  TestCase: FlaskConical,
  TestPlan: FlaskConical,
}

interface DomainColors {
  bg: string
  border: string
  header: string
  text: string
  badge: string
}

/** Fallback palette for unrecognized domains. */
const engineeringColors: DomainColors = {
  bg: 'bg-accent-soft',
  border: 'border-accent',
  header: 'bg-accent-soft',
  text: 'text-accent-fg',
  badge: 'bg-accent-soft text-accent-fg',
}

const domainColors: Record<string, DomainColors> = {
  requirements: {
    bg: 'bg-purple-50 dark:bg-purple-950',
    border: 'border-purple-300 dark:border-purple-700',
    header: 'bg-purple-100 dark:bg-purple-900',
    text: 'text-purple-700 dark:text-purple-300',
    badge:
      'bg-purple-100 dark:bg-purple-800 text-purple-700 dark:text-purple-300',
  },
  engineering: engineeringColors,
  manufacturing: {
    bg: 'bg-warning-soft',
    border: 'border-warning-border',
    header: 'bg-warning-soft',
    text: 'text-warning-fg',
    badge: 'bg-warning-soft text-warning-fg',
  },
  validation: {
    bg: 'bg-teal-50 dark:bg-teal-950',
    border: 'border-teal-300 dark:border-teal-700',
    header: 'bg-teal-100 dark:bg-teal-900',
    text: 'text-teal-700 dark:text-teal-300',
    badge: 'bg-teal-100 dark:bg-teal-800 text-teal-700 dark:text-teal-300',
  },
}

const diffStatusStyles = {
  added: {
    ring: 'ring-2 ring-success',
    bg: 'bg-success-soft/50',
    badgeColor: 'bg-success text-white',
    Icon: Plus,
  },
  removed: {
    ring: 'ring-2 ring-danger',
    bg: 'bg-danger-soft/50',
    badgeColor: 'bg-danger text-white',
    Icon: Minus,
  },
  modified: {
    ring: 'ring-2 ring-warning',
    bg: 'bg-warning-soft/50',
    badgeColor: 'bg-warning text-white',
    Icon: RefreshCw,
  },
  unchanged: {
    ring: '',
    bg: '',
    badgeColor: '',
    Icon: null,
  },
}

const domainIcons: Record<string, LucideIcon> = {
  requirements: ListChecks,
  engineering: Wrench,
  manufacturing: Factory,
  validation: FlaskConical,
}

function ThreadNodeDiffComponent({
  data,
  sourcePosition = Position.Bottom,
  targetPosition = Position.Top,
}: ThreadNodeDiffProps) {
  const { t } = useTranslation(threadNodeDiff_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const domainLabel = (domain: string): string => {
    switch (domain) {
      case 'requirements':
        return t('domainRequirements')
      case 'engineering':
        return t('domainEngineering')
      case 'manufacturing':
        return t('domainManufacturing')
      case 'validation':
        return t('domainValidation')
      default:
        return domain
    }
  }
  const colors = domainColors[data.node.domain] ?? engineeringColors
  const Icon = itemTypeIcons[data.node.itemType] || Box
  const stateStyle = useLifecycleState(data.node.itemType, data.node.state)
  const DomainIcon = domainIcons[data.node.domain] || Wrench
  const diffStyles = diffStatusStyles[data.status]
  const route = getItemDetailRoutePattern(data.node.itemType)

  return (
    <>
      {/* Same handle set as ThreadNode so swimLaneLayout edges resolve. */}
      <Handle
        id={THREAD_HANDLE_TARGET}
        type="target"
        position={targetPosition}
        className="!bg-surface-stronger !w-2 !h-2"
      />
      <Handle
        id={THREAD_HANDLE_TARGET_ALT}
        type="target"
        position={flipPosition(targetPosition)}
        className="!bg-surface-stronger !w-2 !h-2"
      />
      <div
        className={cn(
          'w-[260px] rounded-lg border-2 shadow-sm overflow-hidden relative',
          colors.bg,
          colors.border,
          data.node.isFocalItem &&
            'ring-2 ring-ring ring-offset-2 ring-offset-surface',
          diffStyles.ring,
          diffStyles.bg,
          data.status === 'removed' && 'opacity-60',
        )}
      >
        {/* Diff status badge */}
        {data.status !== 'unchanged' && (
          <div
            className={cn(
              'absolute -top-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center z-10',
              diffStyles.badgeColor,
            )}
          >
            {diffStyles.Icon && <diffStyles.Icon className="h-3.5 w-3.5" />}
          </div>
        )}

        {/* Header with domain indicator */}
        <div
          className={cn(
            'px-3 py-1.5 flex items-center justify-between',
            colors.header,
          )}
        >
          <div className="flex items-center gap-1.5">
            <DomainIcon className={cn('h-3.5 w-3.5', colors.text)} />
            <span className={cn('text-xs font-medium', colors.text)}>
              {domainLabel(data.node.domain)}
            </span>
          </div>
          <span className={cn('text-xs', colors.text)}>
            {data.node.designCode}
          </span>
        </div>

        {/* Main content */}
        <div className="px-3 py-2 space-y-1.5">
          {/* Item number and revision */}
          <div className="flex items-center justify-between">
            {route ? (
              <Link
                to={route}
                params={{ id: data.node.id }}
                className={cn(
                  'text-sm font-semibold text-accent-fg hover:underline',
                  data.status === 'removed' && 'line-through',
                )}
              >
                {data.node.itemNumber}
              </Link>
            ) : (
              <span
                className={cn(
                  'text-sm font-semibold text-fg-secondary',
                  data.status === 'removed' && 'line-through',
                )}
              >
                {data.node.itemNumber}
              </span>
            )}
            <span className="text-xs font-medium text-fg-muted">
              {tc('revisionWithValue', { revision: data.node.revision })}
            </span>
          </div>

          {/* Item name */}
          {data.node.name && (
            <p
              className={cn(
                'text-xs text-fg-secondary truncate',
                data.status === 'removed' && 'line-through',
              )}
            >
              {data.node.name}
            </p>
          )}

          {/* Item type and state badges */}
          <div className="flex items-center gap-2 pt-1">
            <span
              className={cn(
                'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs',
                colors.badge,
              )}
            >
              <Icon className="h-3 w-3" />
              {data.node.itemType}
            </span>
            <span
              className={cn(
                'px-1.5 py-0.5 rounded text-xs',
                stateStyle.className,
              )}
            >
              {stateStyle.label}
            </span>
          </div>

          {/* Field changes (if modified and has changes) */}
          {data.status === 'modified' && data.fieldChanges.length > 0 && (
            <div className="mt-2 pt-2 border-t border-warning-border">
              <p className="text-xs font-medium text-warning-fg mb-1">
                {t('changes', { count: data.fieldChanges.length })}
              </p>
              <div className="space-y-0.5">
                {data.fieldChanges.slice(0, 3).map((change, idx) => (
                  <div key={idx} className="text-xs text-fg-muted truncate">
                    <span className="font-medium">{change.fieldName}:</span>{' '}
                    <span className="text-danger-fg line-through">
                      {String(change.oldValue ?? 'null').slice(0, 10)}
                    </span>
                    {' → '}
                    <span className="text-success-fg">
                      {String(change.newValue ?? 'null').slice(0, 10)}
                    </span>
                  </div>
                ))}
                {data.fieldChanges.length > 3 && (
                  <p className="text-xs text-fg-subtle">
                    {t('more', { count: data.fieldChanges.length - 3 })}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      <Handle
        id={THREAD_HANDLE_SOURCE}
        type="source"
        position={sourcePosition}
        className="!bg-surface-stronger !w-2 !h-2"
      />
      <Handle
        id={THREAD_HANDLE_SOURCE_ALT}
        type="source"
        position={flipPosition(sourcePosition)}
        className="!bg-surface-stronger !w-2 !h-2"
      />
    </>
  )
}

export const ThreadNodeDiff = memo(ThreadNodeDiffComponent)
