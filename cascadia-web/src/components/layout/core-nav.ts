// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  AlertTriangle,
  Cable,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FileText,
  FlaskConical,
  GitBranch,
  Hammer,
  HardDrive,
  ListChecks,
  Network,
  Package,
  PackageCheck,
  Wrench,
} from 'lucide-react'
import { registerNavGroup } from '@/ui/nav-registry'

/**
 * The item groups core ships. Imported once, for its side effect, by the
 * sidebar.
 *
 * Requirements, System Architecture and MES are declared here because their routes still
 * live in this package; each is tagged with its feature module so a deployment
 * that switches the module off loses the group with it. When one becomes a
 * package of its own, its block moves to that package's client registration
 * and nothing else here changes.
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

registerNavGroup({
  id: 'requirements',
  label: 'Requirements',
  order: 20,
  module: 'requirements',
  items: [
    { to: '/requirements', label: 'Requirements', icon: ListChecks },
    {
      to: '/test-plans',
      label: 'Test Plans',
      icon: ClipboardList,
      testId: 'nav-test-plans',
    },
    {
      to: '/test-cases',
      label: 'Test Cases',
      icon: FlaskConical,
      testId: 'nav-test-cases',
    },
  ],
})

registerNavGroup({
  id: 'system-architecture',
  label: 'System Architecture',
  order: 25,
  module: 'system-architecture',
  items: [
    { to: '/system-elements', label: 'System Elements', icon: Network },
    { to: '/interfaces', label: 'Interfaces', icon: Cable },
  ],
})

registerNavGroup({
  id: 'mes',
  label: 'MES',
  order: 30,
  module: 'mes',
  items: [
    {
      to: '/work-orders',
      label: 'Work Orders',
      icon: Wrench,
      testId: 'nav-work-orders',
    },
    {
      to: '/work-instructions',
      label: 'Work Instructions',
      icon: ClipboardCheck,
      testId: 'nav-work-instructions',
    },
    {
      to: '/physical-parts',
      label: 'Physical Parts',
      icon: PackageCheck,
      testId: 'nav-physical-parts',
    },
    { to: '/tools', label: 'Tools', icon: Hammer, testId: 'nav-tools' },
  ],
})
