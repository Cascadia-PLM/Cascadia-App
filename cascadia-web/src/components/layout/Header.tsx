// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import cascadiaLogo from '/cascadia-plm-logo-icon.svg'
import { ThemeToggle } from './ThemeToggle'
import { LanguageSwitcher } from './LanguageSwitcher'
import { Sidebar } from './Sidebar'
import { header_i18n_namespace } from './Header.i18n'
import type { UserInfo } from './types'
import { authSessionQuery, invalidateEverything } from '@/query'
import { apiFetch } from '@/api/client'
import { useSidebar } from '@/sidebar-context'
import { useChatPanel } from '@/ai/chat-context'
import { ProfileDropdown } from '@/components/ProfileDropdown'
import { EnterpriseSearchBar } from '@/components/EnterpriseSearchBar'
import { StartTourButton } from '@/components/tour'
import { Breadcrumbs } from '@/components/navigation/Breadcrumbs'

export function Header() {
  const { t } = useTranslation(header_i18n_namespace)
  const {
    isOpen: sidebarOpen,
    width: sidebarWidth,
    collapsedWidth: sidebarCollapsedWidth,
  } = useSidebar()
  const { isOpen: chatPanelOpen, width: chatPanelWidth } = useChatPanel()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const routerState = useRouterState()
  const currentPath = routerState.location.pathname

  // The root route's beforeLoad already primed this, so the header reads the
  // cache rather than firing its own /auth/session on every mount.
  const { data: session } = useQuery(authSessionQuery())
  const sessionUser = session?.authenticated ? session.user : undefined
  const user: UserInfo | null = sessionUser
    ? {
        id: sessionUser.id,
        email: sessionUser.email,
        ...(sessionUser.name !== null ? { name: sessionUser.name } : {}),
      }
    : null

  const handleLogout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' })
      // Signing out changes identity, so nothing the previous session cached
      // may survive. Navigate first: clearing while the authorized routes are
      // still mounted would send every live query off to refetch and 401
      // before /login unmounts them. On /login only the session query is
      // active, and its refetch correctly reports `authenticated: false`.
      await navigate({ to: '/login' })
      invalidateEverything(queryClient)
    } catch {
      // Silently fail - user will see they're still logged in
    }
  }

  return (
    <>
      <header
        className="sticky top-0 z-40 h-12 px-4 flex items-center justify-between gap-4 bg-surface text-fg border-b border-border-strong transition-[margin] duration-300 ease-in-out"
        style={{
          marginLeft: sidebarOpen ? sidebarWidth : sidebarCollapsedWidth,
          marginRight: chatPanelOpen ? chatPanelWidth : 0,
        }}
      >
        <div className="flex items-center flex-shrink-0">
          <Breadcrumbs />
        </div>

        <div className="flex-1 max-w-2xl mx-auto">
          {user && <EnterpriseSearchBar />}
        </div>

        <div className="flex items-center gap-3 flex-shrink-0">
          <Link
            to="/"
            className="flex items-center gap-1.5 hover:opacity-80 transition-opacity"
          >
            <img src={cascadiaLogo} alt={t('logoAlt')} className="h-6 w-6" />
            <span className="text-base font-bold">Cascadia</span>
            <span className="text-xs text-fg-muted font-normal">PLM</span>
          </Link>
          <div className="w-px h-5 bg-surface-stronger" />
          <StartTourButton />
          <ThemeToggle />
          <LanguageSwitcher />
          {user && <ProfileDropdown user={user} onLogout={handleLogout} />}
        </div>
      </header>

      <Sidebar currentPath={currentPath} />
    </>
  )
}
