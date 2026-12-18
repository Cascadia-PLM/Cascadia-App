// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import type { SidebarNavItemProps } from './types'

export function SidebarNavItem({
  to,
  icon: Icon,
  label,
  isOpen,
  iconSize,
  onClick,
  testId,
  activeOptions,
}: SidebarNavItemProps) {
  const baseClasses = `flex items-center rounded-lg transition-colors mb-2 ${
    isOpen ? 'gap-3 p-3' : 'justify-center p-3'
  }`

  const inactiveClasses = `${baseClasses} hover:bg-surface-muted`
  const activeClasses = `${baseClasses} bg-accent hover:bg-accent text-on-accent`

  return (
    <Link
      to={to}
      onClick={onClick}
      className={inactiveClasses}
      activeProps={{ className: activeClasses }}
      activeOptions={activeOptions}
      data-testid={testId}
      title={isOpen ? undefined : label}
    >
      <Icon size={iconSize} />
      {isOpen && <span className="font-medium">{label}</span>}
    </Link>
  )
}
