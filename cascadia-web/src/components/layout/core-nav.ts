// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  AlertTriangle,
  CheckSquare,
  Cpu,
  FileText,
  GitBranch,
  HardDrive,
  Package,
} from 'lucide-react'
import { coreNav_i18n_namespace } from './core-nav.i18n'
import { navLabel, registerNavGroup } from '@/ui/nav-registry'

/**
 * The item groups core ships. Imported once, for its side effect, by the
 * sidebar.
 *
 * A module package declares its own group from its client registration,
 * tagged with its feature module so a deployment that switches the module
 * off loses the group with it.
 */
registerNavGroup({
  id: 'plm',
  label: navLabel(coreNav_i18n_namespace, 'group'),
  order: 10,
  items: [
    {
      to: '/change-orders',
      label: navLabel(coreNav_i18n_namespace, 'changeOrders'),
      icon: GitBranch,
      testId: 'nav-change-orders',
    },
    {
      to: '/parts',
      label: navLabel(coreNav_i18n_namespace, 'parts'),
      icon: Package,
      testId: 'nav-parts',
    },
    {
      to: '/software',
      label: navLabel(coreNav_i18n_namespace, 'software'),
      icon: Cpu,
      testId: 'nav-software',
    },
    {
      to: '/documents',
      label: navLabel(coreNav_i18n_namespace, 'documents'),
      icon: FileText,
      testId: 'nav-documents',
    },
    {
      to: '/files',
      label: navLabel(coreNav_i18n_namespace, 'files'),
      icon: HardDrive,
      testId: 'nav-files',
    },
    {
      to: '/issues',
      label: navLabel(coreNav_i18n_namespace, 'issues'),
      icon: AlertTriangle,
      testId: 'nav-issues',
    },
    {
      to: '/tasks',
      label: navLabel(coreNav_i18n_namespace, 'tasks'),
      icon: CheckSquare,
    },
  ],
})
