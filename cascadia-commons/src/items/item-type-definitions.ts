// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Shared Item Type Definitions
 *
 * Platform-agnostic metadata for all item types. Contains everything
 * EXCEPT `components` (which differ between server and client).
 *
 * Both registerItemTypes.server.ts and registerItemTypes.tsx import
 * from here and add their own components, ensuring definitions
 * never drift out of sync.
 */

import { LIFECYCLE_IDS } from './lifecycle-ids'
import { partRelationships, partSchema } from './types/part'
import { taskRelationships, taskSchema } from './types/task'
import { documentRelationships, documentSchema } from './types/document'
import {
  changeOrderRelationships,
  changeOrderSchema,
} from './types/change-order'
import {
  workInstructionRelationships,
  workInstructionSchema,
} from './types/work-instruction'
import { issueRelationships, issueSchema } from './types/issue'
import { toolRelationships, toolSchema } from './types/tool'
import {
  physicalPartRelationships,
  physicalPartSchema,
} from './types/physical-part'
import { workOrderItemSchema, workOrderRelationships } from './types/work-order'
import { softwareRelationships, softwareSchema } from './types/software'
import type { RelationshipConfig } from './types/base'
import type { ResourceType } from '../auth/permissions'
import type { z } from 'zod'

/**
 * Everything about an item type except its UI components.
 */
export interface SharedItemTypeDef {
  name: string
  /**
   * The RBAC resource this type's permissions are held against. Every route,
   * AI tool and MCP handler resolves an item type to one of these and then
   * asks the roles table; a type that reaches the fallback would be charged
   * another type's permission, so it is declared here where the entry does
   * not typecheck without it.
   */
  resource: ResourceType
  /**
   * Base path of the type's detail route (`/parts` -> `/parts/$id`). Read by
   * every surface that links to an item — search results, the digital thread,
   * BOM tables. A type missing from the old hand-kept map was simply
   * unlinkable, with nothing to say so.
   */
  detailPath: string
  label: string
  pluralLabel: string
  icon: string
  schema: z.ZodSchema
  lifecycleDefinitionId: string
  relationships: Array<RelationshipConfig>
  searchableFields: Array<string>
  displayField: string
  /** Whether `POST /api/v1/items/batch-create` accepts the type. */
  batchCreatable?: boolean
  /**
   * The key the home page's counts report this type under (`parts`,
   * `requirements`). A type without one is not counted there.
   */
  dashboardStat?: string
  /**
   * Parameters the AI `create_item` tool takes for this type beyond the
   * common ones, by name. Each is optional on the tool and passed through to
   * the type's own create schema, which validates it.
   */
  createToolFields?: Record<string, z.ZodTypeAny>
}

/**
 * All item type definitions, keyed by type name.
 */
export const ITEM_TYPE_DEFINITIONS: Record<string, SharedItemTypeDef> = {
  Part: {
    name: 'Part',
    batchCreatable: true,
    dashboardStat: 'parts',
    resource: 'parts',
    detailPath: '/parts',
    label: 'Part',
    pluralLabel: 'Parts',
    icon: 'Package',
    schema: partSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.part,
    relationships: partRelationships,
    searchableFields: ['itemNumber', 'name', 'description', 'material'],
    displayField: 'itemNumber',
  },

  Document: {
    name: 'Document',
    batchCreatable: true,
    dashboardStat: 'documents',
    resource: 'documents',
    detailPath: '/documents',
    label: 'Document',
    pluralLabel: 'Documents',
    icon: 'FileText',
    schema: documentSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.document,
    relationships: documentRelationships,
    searchableFields: ['itemNumber', 'name', 'description', 'fileName'],
    displayField: 'itemNumber',
  },

  Task: {
    name: 'Task',
    batchCreatable: true,
    dashboardStat: 'tasks',
    resource: 'tasks',
    detailPath: '/tasks',
    label: 'Task',
    pluralLabel: 'Tasks',
    icon: 'CheckSquare',
    schema: taskSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.task,
    relationships: taskRelationships,
    searchableFields: ['itemNumber', 'name', 'description'],
    displayField: 'itemNumber',
  },

  ChangeOrder: {
    name: 'ChangeOrder',
    batchCreatable: true,
    dashboardStat: 'changeOrders',
    resource: 'change_orders',
    detailPath: '/change-orders',
    label: 'Change Order',
    pluralLabel: 'Change Orders',
    icon: 'GitBranch',
    schema: changeOrderSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.changeOrder,
    relationships: changeOrderRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'reasonForChange',
      'impactDescription',
    ],
    displayField: 'itemNumber',
  },

  Issue: {
    name: 'Issue',
    resource: 'issues',
    detailPath: '/issues',
    label: 'Issue',
    pluralLabel: 'Issues',
    icon: 'AlertTriangle',
    schema: issueSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.issue,
    relationships: issueRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'description',
      'category',
      'resolution',
      'rootCause',
    ],
    displayField: 'itemNumber',
  },

  WorkInstruction: {
    name: 'WorkInstruction',
    resource: 'work_instructions',
    detailPath: '/work-instructions',
    label: 'Work Instruction',
    pluralLabel: 'Work Instructions',
    icon: 'ClipboardCheck',
    schema: workInstructionSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.workInstruction,
    relationships: workInstructionRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'description',
      'safetyNotes',
      'requiredTools',
    ],
    displayField: 'itemNumber',
  },

  Software: {
    name: 'Software',
    resource: 'software',
    detailPath: '/software',
    label: 'Software',
    pluralLabel: 'Software',
    icon: 'Cpu',
    schema: softwareSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.part,
    relationships: softwareRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'description',
      'version',
      'targetHardware',
    ],
    displayField: 'itemNumber',
  },

  Tool: {
    name: 'Tool',
    resource: 'tools',
    detailPath: '/tools',
    label: 'Tool',
    pluralLabel: 'Tools',
    icon: 'Wrench',
    schema: toolSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.tool,
    relationships: toolRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'manufacturer',
      'model',
      'location',
    ],
    displayField: 'itemNumber',
  },

  PhysicalPart: {
    name: 'PhysicalPart',
    resource: 'physical_parts',
    detailPath: '/physical-parts',
    label: 'Physical Part',
    pluralLabel: 'Physical Parts',
    icon: 'Package',
    schema: physicalPartSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.physicalPart,
    relationships: physicalPartRelationships,
    searchableFields: ['itemNumber', 'name', 'serialNumber', 'lotNumber'],
    displayField: 'itemNumber',
  },

  WorkOrder: {
    name: 'WorkOrder',
    resource: 'work_orders',
    detailPath: '/work-orders',
    label: 'Work Order',
    pluralLabel: 'Work Orders',
    icon: 'Factory',
    schema: workOrderItemSchema,
    lifecycleDefinitionId: LIFECYCLE_IDS.workOrder,
    relationships: workOrderRelationships,
    searchableFields: ['itemNumber', 'name', 'customerOrder'],
    displayField: 'itemNumber',
  },
}

/**
 * Add an item type a module package owns.
 *
 * Called from the package's definitions file, which every entry point loads
 * before anything else: a good deal of core derives lists from this record as
 * its files are first evaluated (the AI tools' type enum, the create-request
 * union, the browser's detail-route map), and a type registered after that
 * would be missing from each of them with nothing to say so.
 */
export function registerItemTypeDefinition(def: SharedItemTypeDef): void {
  if (def.name in ITEM_TYPE_DEFINITIONS) {
    throw new Error(`Item type "${def.name}" is already defined`)
  }
  ITEM_TYPE_DEFINITIONS[def.name] = def
}
