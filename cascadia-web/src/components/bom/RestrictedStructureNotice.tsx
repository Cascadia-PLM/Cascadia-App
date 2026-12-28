// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { restrictedStructureNotice_i18n_namespace } from './RestrictedStructureNotice.i18n'
import { cn } from '@/utils'

/**
 * Says that a BOM tree on screen is missing what its viewer cannot read.
 *
 * The structure reads withhold an item from a program the viewer cannot open,
 * together with everything beneath it, and send one `hasRestricted` flag in
 * its place. The one thing this notice must not do is stay quiet: a tree that
 * is silently a line short reads as the whole BOM, and gets reviewed, exported
 * and built as one. It says that, and nothing else — no count and no program,
 * both of which were withheld on purpose.
 *
 * A list that is not a BOM, such as where-used, says the same of itself in the
 * words it passes.
 */
export function RestrictedStructureNotice({
  className,
  children,
}: {
  className?: string
  children?: ReactNode
}) {
  const { t } = useTranslation(restrictedStructureNotice_i18n_namespace)
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft p-3 text-sm text-warning-fg',
        className,
      )}
      data-testid="structure-restricted-notice"
    >
      <Lock className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children ?? t('notice')}</span>
    </div>
  )
}
