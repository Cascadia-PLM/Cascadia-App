// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Moon, Sun } from 'lucide-react'
import type { ThemeToggleProps } from './types'
import { useTheme } from '@/theme'
import { cn } from '@/utils'

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme()

  return (
    <button
      onClick={toggleTheme}
      className={cn(
        'p-1.5 hover:bg-surface-muted rounded-lg transition-colors',
        className,
      )}
      aria-label="Toggle theme"
      title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
    >
      {theme === 'light' ? (
        <Moon size={18} className="text-fg-secondary" />
      ) : (
        <Sun size={18} className="text-warning-fg" />
      )}
    </button>
  )
}
