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
import { registerNavGroup } from '@/ui/nav-registry'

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
  label: 'PLM',
  order: 10,
  items: [
    {
      to: '/change-orders',
      label: 'Change Orders',
      icon: GitBranch,
      testId: 'nav-change-orders',
    },
    { to: '/parts', label: 'Parts', icon: Package, testId: 'nav-parts' },
    { to: '/software', label: 'Software', icon: Cpu, testId: 'nav-software' },
    {
      to: '/documents',
      label: 'Documents',
      icon: FileText,
      testId: 'nav-documents',
    },
    { to: '/files', label: 'Files', icon: HardDrive, testId: 'nav-files' },
    {
      to: '/issues',
      label: 'Issues',
      icon: AlertTriangle,
      testId: 'nav-issues',
    },
    { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  ],
})
