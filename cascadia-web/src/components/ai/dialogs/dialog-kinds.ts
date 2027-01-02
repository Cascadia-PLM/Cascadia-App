// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ClipboardList, ListChecks, Table2, Waypoints } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ChatDialogKind } from '@cascadia/commons/ai/dialogs'

/** How each dialog kind presents itself: the button's icon and fallback label. */
export const DIALOG_KIND_META: Record<
  ChatDialogKind,
  {
    labelKey:
      'viewResults' | 'viewGraph' | 'fillInDetails' | 'seeSuggestedActions'
    Icon: LucideIcon
    large: boolean
  }
> = {
  'data-grid': { labelKey: 'viewResults', Icon: Table2, large: true },
  graph: { labelKey: 'viewGraph', Icon: Waypoints, large: true },
  form: { labelKey: 'fillInDetails', Icon: ClipboardList, large: false },
  actions: {
    labelKey: 'seeSuggestedActions',
    Icon: ListChecks,
    large: false,
  },
}
