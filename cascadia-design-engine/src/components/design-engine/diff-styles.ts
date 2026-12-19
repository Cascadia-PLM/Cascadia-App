// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Diff status styling for artifact review — visual pattern adapted from
 * the digital-thread diff nodes (ThreadNodeDiff), reworked for list rows.
 */

import { Minus, Move, Plus, RefreshCw } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { DiffStatus } from '@/design-engine/artifact-diff'

export interface DiffStatusStyle {
  row: string
  badge: string
  label: string
  Icon: LucideIcon | null
}

export const DIFF_STATUS_STYLES: Record<DiffStatus, DiffStatusStyle> = {
  added: {
    row: 'border-l-2 border-l-success bg-success-soft/50',
    badge: 'bg-success text-white',
    label: 'ADDED',
    Icon: Plus,
  },
  removed: {
    row: 'border-l-2 border-l-danger bg-danger-soft/50',
    badge: 'bg-danger text-white',
    label: 'REMOVED',
    Icon: Minus,
  },
  modified: {
    row: 'border-l-2 border-l-warning bg-warning-soft/50',
    badge: 'bg-warning text-white',
    label: 'MODIFIED',
    Icon: RefreshCw,
  },
  unchanged: {
    row: '',
    badge: '',
    label: '',
    Icon: null,
  },
}

export const REPARENTED_ICON = Move
