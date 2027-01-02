// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Handle, Position } from '@xyflow/react'
import { Link } from '@tanstack/react-router'
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Factory,
  FileText,
  ListChecks,
  Package,
  Plus,
  Settings,
  Wrench,
} from 'lucide-react'
import { threadNode_i18n_namespace } from './ThreadNode.i18n'
import {
  THREAD_HANDLE_SOURCE,
  THREAD_HANDLE_SOURCE_ALT,
  THREAD_HANDLE_TARGET,
  THREAD_HANDLE_TARGET_ALT,
} from './swimLaneLayout'
import type { Node, NodeProps } from '@xyflow/react'
import type { LucideIcon } from 'lucide-react'
import type { ThreadNode as ThreadNodeData } from '@cascadia/commons/thread/types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useLifecycleState } from '@/components/items/StateBadge'
import { getItemDetailRoutePattern } from '@/items/item-type-ui'

/** Opposite side of a handle position (Top↔Bottom, Left↔Right). */
export function flipPosition(position: Position): Position {
  switch (position) {
    case Position.Top:
      return Position.Bottom
    case Position.Bottom:
      return Position.Top
    case Position.Left:
      return Position.Right
    case Position.Right:
      return Position.Left
  }
}

type ThreadNodeProps = NodeProps<Node>

/** Expand/collapse display state of one direction of a thread node. */
export type ThreadExpandState = 'expanded' | 'collapsed' | 'leaf'

/**
 * Optional expand/collapse fields injected into node data by
 * DigitalThreadNavigator. Absent (e.g. in the comparison dialog's
 * ThreadNodeDiff flow) the node renders without toggle buttons.
 */
export interface ThreadNodeExpandData {
  expandState?: { up: ThreadExpandState; down: ThreadExpandState }
  isHorizontal?: boolean
  onToggleExpand?: (nodeId: string, direction: 'up' | 'down') => void
}

function ThreadExpandButton({
  direction,
  state,
  isHorizontal,
  onClick,
}: {
  direction: 'up' | 'down'
  state: ThreadExpandState
  isHorizontal: boolean
  onClick: () => void
}) {
  const { t: tc } = useTranslation(common_i18n_namespace)
  if (state === 'leaf') return null

  const isExpanded = state === 'expanded'
  const placement =
    direction === 'up'
      ? isHorizontal
        ? '-left-3 top-1/2 -translate-y-1/2'
        : '-top-3 left-1/2 -translate-x-1/2'
      : isHorizontal
        ? '-right-3 top-1/2 -translate-y-1/2'
        : '-bottom-3 left-1/2 -translate-x-1/2'
  const ExpandedIcon =
    direction === 'up'
      ? isHorizontal
        ? ChevronLeft
        : ChevronUp
      : isHorizontal
        ? ChevronRight
        : ChevronDown

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={`
        nopan nodrag absolute z-10
        flex items-center justify-center
        w-5 h-5 rounded-full
        border border-border-strong
        bg-surface
        text-fg-muted
        hover:bg-surface-muted
        hover:border-accent hover:text-accent-fg
        transition-all shadow-sm
        ${placement}
      `}
      title={tc(
        isExpanded
          ? direction === 'up'
            ? 'collapseUpstream'
            : 'collapseDownstream'
          : direction === 'up'
            ? 'expandUpstream'
            : 'expandDownstream',
      )}
    >
      {isExpanded ? (
        <ExpandedIcon className="h-3 w-3" />
      ) : (
        <Plus className="h-3 w-3" />
      )}
    </button>
  )
}

const itemTypeIcons: Record<string, LucideIcon> = {
  Part: Box,
  Document: FileText,
  ChangeOrder: Settings,
  Requirement: ListChecks,
  Task: ListChecks,
  WorkOrder: Factory,
  PhysicalPart: Package,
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
  physical: {
    bg: 'bg-success-soft',
    border: 'border-success-border',
    header: 'bg-success-soft',
    text: 'text-success-fg',
    badge: 'bg-success-soft text-success-fg',
  },
}

const domainIcons: Record<string, LucideIcon> = {
  requirements: ListChecks,
  engineering: Wrench,
  manufacturing: Factory,
  validation: ListChecks,
  physical: Package,
}

function ThreadNodeComponent({
  id,
  data: rawData,
  sourcePosition = Position.Bottom,
  targetPosition = Position.Top,
}: ThreadNodeProps) {
  const { t } = useTranslation(threadNode_i18n_namespace)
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
      case 'physical':
        return t('domainPhysical')
      default:
        return domain
    }
  }
  const data = rawData as unknown as ThreadNodeData &
    ThreadNodeExpandData & { onClick?: () => void }
  const colors = domainColors[data.domain] ?? engineeringColors
  const Icon = itemTypeIcons[data.itemType] || Box
  const stateStyle = useLifecycleState(data.itemType, data.state)
  const DomainIcon = domainIcons[data.domain] || Wrench
  const route = getItemDetailRoutePattern(data.itemType)
  const { expandState, onToggleExpand } = data
  const isHorizontal = data.isHorizontal ?? false

  return (
    <div className="relative">
      {/* Primary handles sit on the lane-flow sides; the alt pair sits on
          the flipped sides for edges that travel against the lane stacking
          order (see swimLaneLayout). */}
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
      {expandState && onToggleExpand && (
        <ThreadExpandButton
          direction="up"
          state={expandState.up}
          isHorizontal={isHorizontal}
          onClick={() => onToggleExpand(id, 'up')}
        />
      )}
      <div
        className={`
          w-[260px] rounded-lg border-2 shadow-sm overflow-hidden
          ${colors.bg} ${colors.border}
          ${data.isFocalItem ? 'ring-2 ring-ring ring-offset-2 ring-offset-surface' : ''}
        `}
      >
        {/* Header with domain indicator */}
        <div
          className={`px-3 py-1.5 ${colors.header} flex items-center justify-between`}
        >
          <div className="flex items-center gap-1.5">
            <DomainIcon className={`h-3.5 w-3.5 ${colors.text}`} />
            <span className={`text-xs font-medium ${colors.text}`}>
              {domainLabel(data.domain)}
            </span>
          </div>
          <span className={`text-xs ${colors.text}`}>{data.designCode}</span>
        </div>

        {/* Main content */}
        <div className="px-3 py-2 space-y-1.5">
          {/* Item number and revision */}
          <div className="flex items-center justify-between">
            {route ? (
              <Link
                to={route}
                params={{ id: data.id }}
                className="text-sm font-semibold text-accent-fg hover:underline"
              >
                {data.itemNumber}
              </Link>
            ) : (
              <span className="text-sm font-semibold text-fg-secondary">
                {data.itemNumber}
              </span>
            )}
            {/* Physical items are not versioned — a revision is meaningless */}
            {data.domain !== 'physical' && (
              <span className="text-xs font-medium text-fg-muted">
                {tc('revisionWithValue', { revision: data.revision })}
              </span>
            )}
          </div>

          {/* Item name */}
          {data.name && (
            <p className="text-xs text-fg-secondary truncate">{data.name}</p>
          )}

          {/* Item type and state badges */}
          <div className="flex items-center gap-2 pt-1">
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs ${colors.badge}`}
            >
              <Icon className="h-3 w-3" />
              {data.itemType}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-xs ${stateStyle.className}`}
            >
              {stateStyle.label}
            </span>
          </div>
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
      {expandState && onToggleExpand && (
        <ThreadExpandButton
          direction="down"
          state={expandState.down}
          isHorizontal={isHorizontal}
          onClick={() => onToggleExpand(id, 'down')}
        />
      )}
    </div>
  )
}

export const ThreadNodeComponent_ = memo(ThreadNodeComponent)
export { ThreadNodeComponent_ as ThreadNode }
