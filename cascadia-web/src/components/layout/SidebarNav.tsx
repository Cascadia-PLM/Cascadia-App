// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import {
  Activity,
  BarChart3,
  Bot,
  Box,
  Briefcase,
  ChevronDown,
  ChevronRight,
  GitFork,
  Home,
  KeyRound,
  Layers,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  Users,
  Webhook,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SidebarNavItem } from './SidebarNavItem'
import { SidebarSection } from './SidebarSection'
import { NavSubItem } from './NavSubItem'
import './core-nav'
import { sidebar_i18n_namespace } from './Sidebar.i18n'
import type { SidebarNavProps } from './types'
import type { NavGroupDef } from '@/ui/nav-registry'
import { getNavGroups } from '@/ui/nav-registry'
import { useSystemAccess } from '@/hooks/usePermissions'
import { isModuleOn, useFeatureModules } from '@/hooks/useFeatureModules'
import { Slot } from '@/ui/slot-registry'

const COLLAPSED_GROUPS_KEY = 'nav-groups-collapsed'

type NavTranslate = (key: string, options: { ns: string }) => string

/**
 * Narrow the dynamic namespace lookup so TypeScript does not expand every
 * registered namespace at each call site.
 */
function translateNavLabel(t: unknown, label: NavGroupDef['label']): string {
  return (t as NavTranslate)(label.key, { ns: label.ns })
}

function readCollapsedGroups(): Set<string> {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(COLLAPSED_GROUPS_KEY) ?? '[]',
    )
    return new Set(
      Array.isArray(stored)
        ? stored.filter((id): id is string => typeof id === 'string')
        : [],
    )
  } catch {
    // Unreadable storage or a hand-edited value: everything expanded.
    return new Set()
  }
}

function groupHoldsPath(group: NavGroupDef, currentPath: string): boolean {
  return group.items.some(
    (item) => currentPath === item.to || currentPath.startsWith(`${item.to}/`),
  )
}

/**
 * One collapsible block of item links.
 *
 * With the sidebar narrowed to icons there is no room for a header to click,
 * so the header becomes the divider it always was and a collapsed group's
 * icons simply stay away until the sidebar is opened.
 */
function NavGroup({
  group,
  isOpen,
  iconSize,
  onNavClick,
  collapsed,
  onToggle,
}: {
  group: NavGroupDef
  isOpen: boolean
  iconSize: number
  onNavClick: () => void
  collapsed: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation(sidebar_i18n_namespace)

  return (
    <div data-testid={`nav-group-${group.id}`}>
      {isOpen ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="mt-6 mb-2 w-full flex items-center justify-between px-3 text-xs font-semibold text-fg-muted uppercase tracking-wider hover:text-fg-secondary"
          data-testid={`nav-group-toggle-${group.id}`}
        >
          <span>{translateNavLabel(t, group.label)}</span>
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
      ) : (
        <div className="my-2 border-t border-border-strong" />
      )}
      {!collapsed &&
        group.items.map((item) => (
          <SidebarNavItem
            key={item.to}
            to={item.to}
            icon={item.icon}
            label={translateNavLabel(t, item.label)}
            isOpen={isOpen}
            iconSize={iconSize}
            onClick={onNavClick}
            testId={item.testId}
          />
        ))}
    </div>
  )
}

function SectionHeader({ label, isOpen }: { label: string; isOpen: boolean }) {
  if (isOpen) {
    return (
      <div className="mt-6 mb-2 px-3 text-xs font-semibold text-fg-muted uppercase tracking-wider">
        {label}
      </div>
    )
  }
  return <div className="my-2 border-t border-border-strong" />
}

export function SidebarNav({
  isOpen,
  onNavClick,
  currentPath,
  iconSize,
}: SidebarNavProps) {
  const { canAccess: canAccessSystem, canManage: canManageSystem } =
    useSystemAccess()
  const { t } = useTranslation(sidebar_i18n_namespace)
  const [adminExpanded, setAdminExpanded] = useState(false)
  const [designsExpanded, setDesignsExpanded] = useState(false)
  const enabledModules = useFeatureModules()
  const [collapsedGroups, setCollapsedGroups] = useState(readCollapsedGroups)

  const groups = getNavGroups().filter((group) =>
    isModuleOn(enabledModules, group.module),
  )

  const toggleGroup = (id: string) => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try {
        localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...next]))
      } catch {
        // Remembering the choice is a nicety; the toggle still works.
      }
      return next
    })
  }

  // Auto-expand admin section when on admin routes
  useEffect(() => {
    if (currentPath.startsWith('/admin')) {
      setAdminExpanded(true)
    }
  }, [currentPath])

  // Auto-expand designs section when on designs routes
  useEffect(() => {
    if (currentPath.startsWith('/designs')) {
      setDesignsExpanded(true)
    }
  }, [currentPath])

  return (
    <>
      {/* Dashboard */}
      <SidebarNavItem
        to="/"
        icon={Home}
        label={t('dashboard')}
        isOpen={isOpen}
        iconSize={iconSize}
        onClick={onNavClick}
        testId="nav-dashboard"
        activeOptions={{ exact: true }}
      />

      {/* Organization Section */}
      <SectionHeader label={t('organization')} isOpen={isOpen} />

      <SidebarNavItem
        to="/programs"
        icon={Briefcase}
        label={t('programs')}
        isOpen={isOpen}
        iconSize={iconSize}
        onClick={onNavClick}
        testId="nav-programs"
      />

      <SidebarSection
        icon={Box}
        label={t('designs')}
        basePath="/designs"
        isOpen={isOpen}
        isExpanded={designsExpanded}
        onToggle={() => setDesignsExpanded(!designsExpanded)}
        iconSize={iconSize}
        onNavClick={onNavClick}
        currentPath={currentPath}
        testId="nav-designs-expand"
      >
        <NavSubItem
          to="/designs"
          icon={Box}
          label={t('allDesigns')}
          onClick={onNavClick}
          activeOptions={{ exact: true }}
          testId="nav-designs"
        />
        <NavSubItem
          to="/designs/workspaces"
          icon={GitFork}
          label={t('myWorkspaces')}
          onClick={onNavClick}
        />
        <Slot name="designs-nav-items" props={{ onNavClick }} />
      </SidebarSection>

      {/* Item groups — PLM, Requirements, System Architecture, MES — from the nav
          registry. A group whose feature module the deployment switched off
          is not rendered at all. */}
      {groups.map((group) => (
        <NavGroup
          key={group.id}
          group={group}
          isOpen={isOpen}
          iconSize={iconSize}
          onNavClick={onNavClick}
          collapsed={
            collapsedGroups.has(group.id) && !groupHoldsPath(group, currentPath)
          }
          onToggle={() => toggleGroup(group.id)}
        />
      ))}

      {/* Analytics Section */}
      <SectionHeader label={t('analytics')} isOpen={isOpen} />

      <SidebarNavItem
        to="/reports"
        icon={BarChart3}
        label={t('reports')}
        isOpen={isOpen}
        iconSize={iconSize}
        onClick={onNavClick}
      />

      {/* System Section — hidden entirely from roles without the `system`
          grant, which is Administrator and Power User only. The pages
          behind it guard themselves in `beforeLoad` and every API route
          under them re-checks server-side; this only decides what the
          navigation offers. */}
      {canAccessSystem && (
        <>
          <SectionHeader label={t('system')} isOpen={isOpen} />

          <SidebarNavItem
            to="/lifecycles"
            icon={RotateCcw}
            label={t('lifecycles')}
            isOpen={isOpen}
            iconSize={iconSize}
            onClick={onNavClick}
          />

          <SidebarNavItem
            to="/users"
            icon={Users}
            label={t('users')}
            isOpen={isOpen}
            iconSize={iconSize}
            onClick={onNavClick}
          />
          {/* Administration is a further step up: every route under
              /admin enforces `system:manage`, which a Power User does
              not hold. */}
          {canManageSystem && (
            <SidebarSection
              icon={Settings}
              label={t('administration')}
              basePath="/admin"
              isOpen={isOpen}
              isExpanded={adminExpanded}
              onToggle={() => setAdminExpanded(!adminExpanded)}
              iconSize={iconSize}
              onNavClick={onNavClick}
              currentPath={currentPath}
            >
              <NavSubItem
                to="/admin"
                icon={Settings}
                label={t('settings')}
                onClick={onNavClick}
                activeOptions={{ exact: true }}
              />
              <NavSubItem
                to="/admin/roles"
                icon={Shield}
                label={t('rolesPermissions')}
                onClick={onNavClick}
              />
              <NavSubItem
                to="/admin/item-types"
                icon={Layers}
                label={t('itemTypes')}
                onClick={onNavClick}
              />
              <NavSubItem
                to="/admin/api-keys"
                icon={KeyRound}
                label={t('apiKeys')}
                onClick={onNavClick}
              />
              <NavSubItem
                to="/admin/jobs"
                icon={Activity}
                label={t('jobs')}
                onClick={onNavClick}
              />
              <NavSubItem
                to="/admin/events"
                icon={Radio}
                label={t('domainEvents')}
                onClick={onNavClick}
              />
              <NavSubItem
                to="/admin/webhooks"
                icon={Webhook}
                label={t('webhooks')}
                onClick={onNavClick}
              />
              <NavSubItem
                to="/admin/ai"
                icon={Bot}
                label={t('aiAssistant')}
                onClick={onNavClick}
              />
            </SidebarSection>
          )}
        </>
      )}
    </>
  )
}
