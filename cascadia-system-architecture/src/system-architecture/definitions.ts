// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this module *is*, as data: its feature module, its two item types and
 * their numbering, its edge types and its permission resource.
 *
 * Shared by the server and the browser, so it imports nothing that reaches a
 * database or a component. `defineSystemArchitecture()` is called from
 * `cascadia-app/src/modules.definitions.ts`, which every entry point imports
 * before anything else — core derives a good many lists from these tables as
 * its files are first evaluated, and a definition that arrived later would be
 * missing from each of them.
 *
 * Always called, whether or not the deployment runs the module: a deployment
 * that switched it off still holds whatever was created while it was on, and
 * a release or a checkout that meets such a row has to know its type.
 */

import type {} from './item-types.i18n'
import { registerPermissionResource } from '@cascadia/commons/auth/permissions'
import { registerItemTypeDefinition } from '@cascadia/commons/items/item-type-definitions'
import { registerNumberingScheme } from '@cascadia/commons/items/numbering/schemes'
import {
  extendRelationshipEnds,
  registerRelationshipType,
} from '@cascadia/commons/items/relationships/catalog'
import { defineFeatureModule } from '@cascadia/commons/modules/feature-modules'
import {
  CONNECTS_RELATIONSHIP,
  DECOMPOSES_RELATIONSHIP,
  REALIZED_BY_RELATIONSHIP,
} from './relationships'
import { ItemTypeText } from '@/items/item-type-text'
import {
  interfaceItemSchema,
  interfaceRelationships,
} from '@/items/types/interface'
import {
  systemElementRelationships,
  systemElementSchema,
} from '@/items/types/system-element'

declare module '@cascadia/commons/modules/feature-modules' {
  interface PackageFeatureModules {
    'system-architecture': true
  }
}

declare module '@cascadia/commons/auth/permissions' {
  interface PackageResourceTypes {
    /** System elements and the interfaces between them. */
    system_elements: true
  }
}

/** The id of this package's feature module. */
export const SYSTEM_ARCHITECTURE_MODULE = 'system-architecture'

/**
 * The well-known ids of the two default lifecycles. They were core's
 * (`LIFECYCLE_IDS`, where the gap is noted) and existing databases hold rows
 * under them, so they do not change.
 */
export const SYSTEM_ARCHITECTURE_LIFECYCLE_IDS = {
  systemElement: '00000000-0000-4000-8000-000000000115',
  interface: '00000000-0000-4000-8000-000000000116',
} as const

/** The edge family the graph draws the architecture's own edges in. */
export const ARCHITECTURE_EDGE_FAMILY = 'architecture'

export const SYSTEM_ARCHITECTURE_ITEM_TYPES = [
  'SystemElement',
  'Interface',
] as const

let done = false

/** Declare the module to core. Idempotent. */
export function defineSystemArchitecture(): void {
  if (done) return
  done = true

  defineFeatureModule({
    id: SYSTEM_ARCHITECTURE_MODULE,
    label: 'System Architecture',
    description:
      'Systems engineering: system elements, interfaces, the architecture diagram and SysML exchange.',
    itemTypes: [...SYSTEM_ARCHITECTURE_ITEM_TYPES],
    // No API paths: a deployment without the module never mounts its routes,
    // so there is nothing for the server's gate to refuse.
    apiPrefixes: [],
    apiPatterns: [],
    webPrefixes: ['/system-elements', '/interfaces'],
    eventTypePrefixes: [],
    threadDomains: [],
    // A system element is where a requirement is allocated before a part
    // exists; the architecture read reports those allocations.
    requires: ['requirements'],
  })

  registerPermissionResource('system_elements', {
    Administrator: ['create', 'read', 'update', 'delete', 'approve'],
    'Power User': ['create', 'read', 'update', 'delete'],
    Approver: ['read', 'update', 'approve'],
    User: ['create', 'read', 'update'],
    'View Only': ['read'],
  })

  registerItemTypeDefinition({
    name: 'SystemElement',
    resource: 'system_elements',
    detailPath: '/system-elements',
    label: ItemTypeText(
      'modules.systemArchitecture.itemTypes',
      'SystemElement',
    ),
    description: ItemTypeText(
      'modules.systemArchitecture.itemTypes.description',
      'SystemElement',
    ),
    icon: 'Network',
    schema: systemElementSchema,
    lifecycleDefinitionId: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.systemElement,
    relationships: systemElementRelationships,
    searchableFields: ['itemNumber', 'name', 'description'],
    displayField: 'itemNumber',
  })
  // An interface is part of the architecture, so it is held against the
  // resource the elements it joins are: whoever may edit an element may edit
  // the interfaces between them.
  registerItemTypeDefinition({
    name: 'Interface',
    resource: 'system_elements',
    detailPath: '/interfaces',
    label: ItemTypeText('modules.systemArchitecture.itemTypes', 'Interface'),
    description: ItemTypeText(
      'modules.systemArchitecture.itemTypes.description',
      'Interface',
    ),
    icon: 'Cable',
    schema: interfaceItemSchema,
    lifecycleDefinitionId: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.interface,
    relationships: interfaceRelationships,
    searchableFields: ['itemNumber', 'name', 'description'],
    displayField: 'itemNumber',
  })

  registerNumberingScheme('SystemElement', {
    segments: [
      { type: 'literal', value: 'SE' },
      { type: 'sequence', scope: 'global', padding: 6 },
    ],
    allowManualEntry: true,
  })
  registerNumberingScheme('Interface', {
    segments: [
      { type: 'literal', value: 'IF' },
      { type: 'sequence', scope: 'global', padding: 6 },
    ],
    allowManualEntry: true,
  })

  registerRelationshipType({
    value: DECOMPOSES_RELATIONSHIP,
    label: 'Decomposes into',
    description:
      'This system element decomposes into the child element — the architecture tree, which is not the BOM',
    sourceTypes: ['SystemElement'],
    targetTypes: ['SystemElement'],
    guardEnd: 'source',
    suspectable: false,
    // The architecture tree: a structural edge like `BOM`, so it joins the
    // conflict signatures, and the relationship service refuses a cycle.
    composite: true,
    acyclic: true,
    family: ARCHITECTURE_EDGE_FAMILY,
    // Serialized as a composite PartUsage owned by the parent's definition.
    sysmlName: 'PartUsage',
  })
  registerRelationshipType({
    value: REALIZED_BY_RELATIONSHIP,
    label: 'Realized by',
    description:
      'This system element is realized by the item that implements it',
    sourceTypes: ['SystemElement'],
    // What a system element is realized by: the physical and software items.
    targetTypes: ['Part', 'Software'],
    guardEnd: 'source',
    suspectable: true,
    composite: false,
    family: ARCHITECTURE_EDGE_FAMILY,
    sysmlName: 'Allocate',
  })
  registerRelationshipType({
    value: CONNECTS_RELATIONSHIP,
    label: 'Connects',
    description:
      'This interface attaches to the system element, at the port the link names — one end of a line in the block diagram',
    sourceTypes: ['Interface'],
    targetTypes: ['SystemElement'],
    // What an interface joins is the interface's own content: changing it
    // inside an ECO needs the interface checked out, not the elements.
    guardEnd: 'source',
    // Not judged for staleness: an attachment whose port has gone is
    // reported as such by the architecture read instead.
    suspectable: false,
    composite: false,
    sysmlName: 'ConnectionUsage',
  })

  // A system element is the logical home a requirement has before any part
  // exists, and an interface is where an interface requirement lands. The
  // element's own `REALIZED_BY` edge is the second hop to the part; the
  // requirements matrix follows it through the hop the server registers.
  extendRelationshipEnds('ALLOCATED_TO', {
    targetTypes: ['SystemElement', 'Interface'],
  })
}
