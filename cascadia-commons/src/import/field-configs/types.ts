// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ImportContext, ImportItemType, ValidatedRow } from '../types'
import type { z } from 'zod'

/**
 * Configuration for an item field that can be imported
 */
export interface ItemFieldConfig {
  /** Internal field name matching the schema */
  field: string
  /** Human-readable label */
  label: string
  /** Whether this field is required for import */
  required: boolean
  /** Whether to auto-generate if not provided */
  autoGenerate?: boolean
  /** Column header aliases for auto-detection (lowercase) */
  aliases: Array<string>
  /** Field type for validation display */
  type: 'string' | 'number' | 'enum' | 'date'
  /** Allowed enum values if type is 'enum' */
  enumValues?: Array<string>
  /** Example value for template */
  example?: string
}

/**
 * Configuration for an import item type
 */
export interface ImportTypeConfig {
  /** The item type identifier */
  itemType: ImportItemType
  /** Fields available for this item type */
  fields: Array<ItemFieldConfig>
  /** Whether this item type requires a design context */
  requiresDesign: boolean
  /** Whether this item type supports BOM relationships */
  supportsBom: boolean
  /** API endpoint for import */
  apiEndpoint: string
  /** Singular label for UI */
  singularLabel: string
  /** Plural label for UI */
  pluralLabel: string
  /**
   * The schema one mapped row must satisfy. Core's three types have theirs
   * wired in the validator; a type a module package registers supplies it.
   */
  rowSchema?: z.ZodTypeAny
  /**
   * A pass over the whole validated sheet, for a type whose rows depend on
   * each other — a requirement sheet's parent column. Returns the rows with
   * any further errors attached.
   */
  validateSheet?: (rows: Array<ValidatedRow>) => Array<ValidatedRow>
  /**
   * Builds the body posted to `apiEndpoint` from the rows that validated.
   * A module's type supplies it; core's are built by the import dialog.
   */
  buildRequest?: (rows: Array<ValidatedRow>, context: ImportContext) => unknown
}
