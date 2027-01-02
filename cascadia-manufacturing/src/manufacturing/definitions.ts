// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this module *is*, as data: its feature module, its four item types
 * and their numbering, and its permission resources.
 *
 * Shared by the server and the browser, so it imports nothing that reaches a
 * database or a component. `defineManufacturing()` is called from
 * `cascadia-app/src/modules.definitions.ts`, which every entry point imports
 * before anything else — core derives a good many lists from these tables as
 * its files are first evaluated, and a definition that arrived later would be
 * missing from each of them.
 *
 * Always called, whether or not the deployment runs the module: a deployment
 * that switched it off still holds whatever was created while it was on.
 */

import type {} from './item-types.i18n'
import { registerPermissionResource } from '@cascadia/commons/auth/permissions'
import { registerItemTypeDefinition } from '@cascadia/commons/items/item-type-definitions'
import { registerNumberingScheme } from '@cascadia/commons/items/numbering/schemes'
import { defineFeatureModule } from '@cascadia/commons/modules/feature-modules'
import type { PermissionAction } from '@cascadia/commons/auth/permissions'
import { ItemTypeText } from '@/items/item-type-text'
import {
  physicalPartRelationships,
  physicalPartSchema,
} from '@/items/types/physical-part'
import { toolRelationships, toolSchema } from '@/items/types/tool'
import {
  workInstructionRelationships,
  workInstructionSchema,
} from '@/items/types/work-instruction'
import {
  workOrderItemSchema,
  workOrderRelationships,
} from '@/items/types/work-order'

declare module '@cascadia/commons/modules/feature-modules' {
  interface PackageFeatureModules {
    manufacturing: true
  }
}

declare module '@cascadia/commons/auth/permissions' {
  interface PackageResourceTypes {
    tools: true
    work_instructions: true
    work_orders: true
    physical_parts: true
  }
}

/** The id of this package's feature module. */
export const MANUFACTURING_MODULE = 'manufacturing'

/**
 * The design type this module owns: a Manufacturing design holds an MBOM
 * derived from an Engineering design. The value is one of core's design
 * types; what creates, shows and derives such a design is here.
 */
export const MANUFACTURING_DESIGN_TYPE = 'Manufacturing'

/**
 * The well-known ids of the four default lifecycles. They were core's
 * (`LIFECYCLE_IDS`, where the gap is noted) and existing databases hold rows
 * under them, so they do not change.
 */
export const MANUFACTURING_LIFECYCLE_IDS = {
  workInstruction: '00000000-0000-4000-8000-000000000109',
  tool: '00000000-0000-4000-8000-000000000111',
  physicalPart: '00000000-0000-4000-8000-000000000113',
  workOrder: '00000000-0000-4000-8000-000000000114',
} as const

/** The digital-thread lanes this module's items sit in. */
export const MANUFACTURING_THREAD_DOMAIN = 'manufacturing'
export const PHYSICAL_THREAD_DOMAIN = 'physical'

const CRUD: Array<PermissionAction> = ['create', 'read', 'update', 'delete']

export const MANUFACTURING_ITEM_TYPES = [
  'WorkInstruction',
  'Tool',
  'PhysicalPart',
  'WorkOrder',
] as const

let done = false

/** Declare the module to core. Idempotent. */
export function defineManufacturing(): void {
  if (done) return
  done = true

  defineFeatureModule({
    id: MANUFACTURING_MODULE,
    label: 'Manufacturing',
    description:
      'Manufacturing execution: work instructions, work orders, physical parts, tools and manufacturing BOMs.',
    itemTypes: [...MANUFACTURING_ITEM_TYPES],
    designTypes: [MANUFACTURING_DESIGN_TYPE],
    // No API paths: a deployment without the module never mounts its routes,
    // so there is nothing for the server's gate to refuse.
    apiPrefixes: [],
    apiPatterns: [],
    webPrefixes: [
      '/work-instructions',
      '/work-orders',
      '/physical-parts',
      '/tools',
    ],
    eventTypePrefixes: ['work_order.'],
    threadDomains: [MANUFACTURING_THREAD_DOMAIN, PHYSICAL_THREAD_DOMAIN],
    requires: [],
  })

  registerPermissionResource('tools', {
    Administrator: CRUD,
    'Power User': CRUD,
    Approver: ['read', 'update'],
    User: ['create', 'read', 'update'],
    'View Only': ['read'],
  })
  for (const resource of [
    'work_instructions',
    'work_orders',
    'physical_parts',
  ] as const) {
    registerPermissionResource(resource, {
      Administrator: CRUD,
      'Power User': CRUD,
      Approver: ['read', 'update', 'approve'],
      User: ['create', 'read', 'update'],
      'View Only': ['read'],
    })
  }

  registerItemTypeDefinition({
    name: 'WorkInstruction',
    resource: 'work_instructions',
    detailPath: '/work-instructions',
    label: ItemTypeText('modules.manufacturing.itemTypes', 'WorkInstruction'),
    description: ItemTypeText(
      'modules.manufacturing.itemTypes.description',
      'WorkInstruction',
    ),
    icon: 'ClipboardCheck',
    schema: workInstructionSchema,
    lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.workInstruction,
    relationships: workInstructionRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'description',
      'safetyNotes',
      'requiredTools',
    ],
    displayField: 'itemNumber',
  })
  registerItemTypeDefinition({
    name: 'Tool',
    resource: 'tools',
    detailPath: '/tools',
    label: ItemTypeText('modules.manufacturing.itemTypes', 'Tool'),
    description: ItemTypeText(
      'modules.manufacturing.itemTypes.description',
      'Tool',
    ),
    icon: 'Wrench',
    schema: toolSchema,
    lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.tool,
    relationships: toolRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'manufacturer',
      'model',
      'location',
    ],
    displayField: 'itemNumber',
  })
  registerItemTypeDefinition({
    name: 'PhysicalPart',
    resource: 'physical_parts',
    detailPath: '/physical-parts',
    label: ItemTypeText('modules.manufacturing.itemTypes', 'PhysicalPart'),
    description: ItemTypeText(
      'modules.manufacturing.itemTypes.description',
      'PhysicalPart',
    ),
    icon: 'Package',
    schema: physicalPartSchema,
    lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.physicalPart,
    relationships: physicalPartRelationships,
    searchableFields: ['itemNumber', 'name', 'serialNumber', 'lotNumber'],
    displayField: 'itemNumber',
  })
  registerItemTypeDefinition({
    name: 'WorkOrder',
    resource: 'work_orders',
    detailPath: '/work-orders',
    label: ItemTypeText('modules.manufacturing.itemTypes', 'WorkOrder'),
    description: ItemTypeText(
      'modules.manufacturing.itemTypes.description',
      'WorkOrder',
    ),
    icon: 'Factory',
    schema: workOrderItemSchema,
    lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.workOrder,
    relationships: workOrderRelationships,
    searchableFields: ['itemNumber', 'name', 'customerOrder'],
    displayField: 'itemNumber',
  })

  registerNumberingScheme('WorkInstruction', {
    segments: [
      { type: 'literal', value: 'WI' },
      { type: 'sequence', scope: 'global', padding: 6 },
    ],
    allowManualEntry: true,
  })
  registerNumberingScheme('Tool', {
    segments: [
      { type: 'literal', value: 'TOOL' },
      { type: 'sequence', scope: 'global', padding: 6 },
    ],
    allowManualEntry: true,
  })
  // Physical instances (serialized units and lots). The item number is a
  // stable handle — the display identity is the serial/lot number itself.
  registerNumberingScheme('PhysicalPart', {
    segments: [
      { type: 'literal', value: 'PP' },
      { type: 'sequence', scope: 'global', padding: 6 },
    ],
    allowManualEntry: false,
  })
  // Matches the pre-promotion WO-###### format, so migrated numbers and new
  // ones are indistinguishable.
  registerNumberingScheme('WorkOrder', {
    segments: [
      { type: 'literal', value: 'WO' },
      { type: 'sequence', scope: 'global', padding: 6 },
    ],
    allowManualEntry: false,
  })
}
