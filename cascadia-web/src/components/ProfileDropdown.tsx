// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { KeyRound, LogOut, User } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { profileDropdown_i18n_namespace } from './ProfileDropdown.i18n'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'

interface ProfileDropdownProps {
  user: {
    id: string
    email: string
    name?: string
  }
  onLogout: () => void
}

export function ProfileDropdown({ user, onLogout }: ProfileDropdownProps) {
  const { t } = useTranslation(profileDropdown_i18n_namespace)
  const displayName = user.name || t('userFallback')

  const handleLogoutClick = () => {
    onLogout()
  }

  // Generate initials from name or email
  const getInitials = () => {
    if (user.name) {
      return user.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    }
    return user.email[0]?.toUpperCase() ?? ''
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex items-center justify-center w-8 h-8 rounded-full bg-accent hover:bg-accent-hover text-white font-medium text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          data-testid="profile-dropdown"
        >
          {/* The spoken name starts with what is shown, so "click SA" works
              for speech input; the rest says what the button opens. */}
          {getInitials()}
          <span className="sr-only">
            {t('accountMenu', { name: displayName })}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">{displayName}</p>
            <p className="text-xs leading-none text-fg-muted">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/profile" className="flex items-center cursor-pointer">
            <User className="mr-2 h-4 w-4" />
            <span>{t('profile')}</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link
            to="/profile/api-keys"
            className="flex items-center cursor-pointer"
          >
            <KeyRound className="mr-2 h-4 w-4" />
            <span>{t('apiKeys')}</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleLogoutClick}
          className="cursor-pointer text-danger-fg focus:text-danger-fg"
        >
          <LogOut className="mr-2 h-4 w-4" />
          <span>{t('logout')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
