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
import { issueRelationships, issueSchema } from './types/issue'
import { softwareRelationships, softwareSchema } from './types/software'
import type { ItemTypeTextRef, RelationshipConfig } from './types/base'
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
  label: ItemTypeTextRef
  /** Localized short description of the item type. */
  description: ItemTypeTextRef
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

/** i18next namespace owned by core's item-type definitions. */
export const CORE_ITEM_TYPE_I18N_NAMESPACE = 'items.coreTypes'
export const CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE =
  'items.coreTypes.description'

/**
 * Core's built-in item type definitions. Kept as its own const so callers can
 * derive the built-in key union with `keyof typeof` without a central list.
 */
export const CORE_ITEM_TYPE_DEFINITIONS = {
  Part: {
    name: 'Part',
    batchCreatable: true,
    dashboardStat: 'parts',
    resource: 'parts',
    detailPath: '/parts',
    label: { ns: CORE_ITEM_TYPE_I18N_NAMESPACE, key: 'Part' },
    description: {
      ns: CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE,
      key: 'Part',
    },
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
    label: { ns: CORE_ITEM_TYPE_I18N_NAMESPACE, key: 'Document' },
    description: {
      ns: CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE,
      key: 'Document',
    },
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
    label: { ns: CORE_ITEM_TYPE_I18N_NAMESPACE, key: 'Task' },
    description: {
      ns: CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE,
      key: 'Task',
    },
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
    label: { ns: CORE_ITEM_TYPE_I18N_NAMESPACE, key: 'ChangeOrder' },
    description: {
      ns: CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE,
      key: 'ChangeOrder',
    },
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
    label: { ns: CORE_ITEM_TYPE_I18N_NAMESPACE, key: 'Issue' },
    description: {
      ns: CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE,
      key: 'Issue',
    },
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

  Software: {
    name: 'Software',
    resource: 'software',
    detailPath: '/software',
    label: { ns: CORE_ITEM_TYPE_I18N_NAMESPACE, key: 'Software' },
    description: {
      ns: CORE_ITEM_TYPE_DESCRIPTION_I18N_NAMESPACE,
      key: 'Software',
    },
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
} satisfies Record<string, SharedItemTypeDef>

/**
 * All item type definitions, keyed by type name. Core's built-ins are seeded
 * here; module packages add theirs through `registerItemTypeDefinition`.
 */
export const ITEM_TYPE_DEFINITIONS: Record<string, SharedItemTypeDef> = {
  ...CORE_ITEM_TYPE_DEFINITIONS,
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
