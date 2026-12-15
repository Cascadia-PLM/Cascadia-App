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
import { registerNavGroup } from '@/ui/nav-registry'

const label = (key: string) => ({ ns: coreNav_i18n_namespace, key })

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
  label: label('group'),
  order: 10,
  items: [
    {
      to: '/change-orders',
      label: label('changeOrders'),
      icon: GitBranch,
      testId: 'nav-change-orders',
    },
    {
      to: '/parts',
      label: label('parts'),
      icon: Package,
      testId: 'nav-parts',
    },
    {
      to: '/software',
      label: label('software'),
      icon: Cpu,
      testId: 'nav-software',
    },
    {
      to: '/documents',
      label: label('documents'),
      icon: FileText,
      testId: 'nav-documents',
    },
    {
      to: '/files',
      label: label('files'),
      icon: HardDrive,
      testId: 'nav-files',
    },
    {
      to: '/issues',
      label: label('issues'),
      icon: AlertTriangle,
      testId: 'nav-issues',
    },
    { to: '/tasks', label: label('tasks'), icon: CheckSquare },
  ],
})
