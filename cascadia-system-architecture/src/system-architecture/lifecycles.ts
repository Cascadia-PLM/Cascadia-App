// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The default lifecycles of this module's item types. Registered with core's
 * defaults in `register.server.ts`, so a seed writes them with core's own.
 */

import { SYSTEM_ARCHITECTURE_LIFECYCLE_IDS } from './definitions'
import type {
  DefaultLifecycle,
  DefaultLifecycleLink,
} from '@/items/default-lifecycles'
import {
  PART_LIFECYCLE_DEFINITION,
  withLayout,
} from '@/items/default-lifecycles'

/**
 * System elements: Driven like a Part — the architecture an ECO reshapes is
 * isolated on its branch until the release, exactly as the BOM is — with the
 * Part definition's states and mappings, scoped to the type.
 */
export const SYSTEM_ELEMENT_LIFECYCLE_DEFINITION = {
  ...PART_LIFECYCLE_DEFINITION,
  description:
    'System element lifecycle. Release, revision and obsolescence go through ECOs, as for Parts.',
  applicableItemTypes: ['SystemElement'],
}

/**
 * Interfaces: the system-element definition scoped to the type. An interface
 * is architecture like the elements it joins, so an ECO reshapes it on its
 * branch and releases it the same way.
 */
export const INTERFACE_LIFECYCLE_DEFINITION = {
  ...SYSTEM_ELEMENT_LIFECYCLE_DEFINITION,
  description:
    'Interface lifecycle. Release, revision and obsolescence go through ECOs, as for System Elements.',
  applicableItemTypes: ['Interface'],
}

export const SYSTEM_ARCHITECTURE_LIFECYCLES: ReadonlyArray<{
  lifecycle: DefaultLifecycle
  link: DefaultLifecycleLink
}> = [
  {
    lifecycle: {
      id: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.systemElement,
      name: 'System Element - Default Lifecycle',
      lifecycleType: 'Driven',
      definition: withLayout(SYSTEM_ELEMENT_LIFECYCLE_DEFINITION),
      // v1: shipped with the systems-engineering architecture (Phase 5).
      version: 1,
    },
    link: {
      itemType: 'SystemElement',
      lifecycleDefinitionId: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.systemElement,
    },
  },
  {
    lifecycle: {
      id: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.interface,
      name: 'Interface - Default Lifecycle',
      lifecycleType: 'Driven',
      definition: withLayout(INTERFACE_LIFECYCLE_DEFINITION),
      // v1: shipped with interfaces as items.
      version: 1,
    },
    link: {
      itemType: 'Interface',
      lifecycleDefinitionId: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.interface,
    },
  },
]
