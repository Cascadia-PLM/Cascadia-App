// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import type { NavSubItemProps } from './types'

export function NavSubItem({
  to,
  icon: Icon,
  label,
  onClick,
  activeOptions,
  testId,
}: NavSubItemProps) {
  const baseClasses =
    'flex items-center gap-3 p-2 rounded-lg transition-colors mb-1 text-sm'
  const inactiveClasses = `${baseClasses} hover:bg-surface-muted`
  const activeClasses = `${baseClasses} bg-accent-soft text-accent-fg hover:bg-accent-soft`

  return (
    <Link
      to={to}
      onClick={onClick}
      activeOptions={activeOptions}
      className={inactiveClasses}
      activeProps={{ className: activeClasses }}
      data-testid={testId}
    >
      <Icon size={16} />
      <span className="font-medium">{label}</span>
    </Link>
  )
}
