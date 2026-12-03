// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

// Types
import { BOM_FIELDS, PART_FIELDS } from './part-fields'
import { DOCUMENT_FIELDS } from './document-fields'
import { ISSUE_FIELDS } from './issue-fields'
import type { ImportItemType } from '../types'
import type { ImportTypeConfig, ItemFieldConfig } from './types'

export type { ItemFieldConfig, ImportTypeConfig } from './types'

// Field configurations
export { PART_FIELDS, BOM_FIELDS } from './part-fields'
export { DOCUMENT_FIELDS } from './document-fields'
export { ISSUE_FIELDS } from './issue-fields'

/**
 * Registry of all import type configurations
 */
const IMPORT_TYPE_CONFIGS: Record<string, ImportTypeConfig> = {
  Part: {
    itemType: 'Part',
    fields: PART_FIELDS,
    requiresDesign: true,
    supportsBom: true,
    apiEndpoint: '/api/v1/import/parts',
    singularLabel: 'Part',
    pluralLabel: 'Parts',
  },
  Document: {
    itemType: 'Document',
    fields: DOCUMENT_FIELDS,
    requiresDesign: true,
    supportsBom: false,
    apiEndpoint: '/api/v1/import/documents',
    singularLabel: 'Document',
    pluralLabel: 'Documents',
  },
  Issue: {
    itemType: 'Issue',
    fields: ISSUE_FIELDS,
    requiresDesign: false,
    supportsBom: false,
    apiEndpoint: '/api/v1/import/issues',
    singularLabel: 'Issue',
    pluralLabel: 'Issues',
  },
}

/**
 * Get the import configuration for a specific item type
 */
export function getImportConfig(itemType: ImportItemType): ImportTypeConfig {
  const config = IMPORT_TYPE_CONFIGS[itemType]
  if (!config) throw new Error(`No import is registered for "${itemType}"`)
  return config
}

/**
 * Add the sheet import of an item type a module package owns. Called from
 * the package's definitions file. Throws on a type already registered.
 */
export function registerImportType(config: ImportTypeConfig): void {
  if (IMPORT_TYPE_CONFIGS[config.itemType]) {
    throw new Error(`Import type "${config.itemType}" is already registered`)
  }
  IMPORT_TYPE_CONFIGS[config.itemType] = config
}

/** Whether a sheet import exists for the item type. */
export function isImportItemType(itemType: string): itemType is ImportItemType {
  return itemType in IMPORT_TYPE_CONFIGS
}

/**
 * Get the fields for a specific item type
 */
export function getFieldsForItemType(
  itemType: ImportItemType,
): Array<ItemFieldConfig> {
  return getImportConfig(itemType).fields
}

/**
 * Get all fields for a specific item type (including BOM fields for Parts)
 */
export function getAllFieldsForItemType(
  itemType: ImportItemType,
): Array<ItemFieldConfig> {
  const config = getImportConfig(itemType)
  if (config.supportsBom) {
    return [...config.fields, ...BOM_FIELDS]
  }
  return config.fields
}

/**
 * Get field config by field name for a specific item type
 */
export function getFieldConfigForType(
  itemType: ImportItemType,
  field: string,
): ItemFieldConfig | undefined {
  return getAllFieldsForItemType(itemType).find((f) => f.field === field)
}

/**
 * Get required fields for a specific item type
 */
export function getRequiredFieldsForType(
  itemType: ImportItemType,
): Array<ItemFieldConfig> {
  return getFieldsForItemType(itemType).filter((f) => f.required)
}

/**
 * Get auto-generate fields for a specific item type
 */
export function getAutoGenerateFieldsForType(
  itemType: ImportItemType,
): Array<ItemFieldConfig> {
  return getFieldsForItemType(itemType).filter((f) => f.autoGenerate)
}
