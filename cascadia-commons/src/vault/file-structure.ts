// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'

/**
 * The CAD structure snapshot contract: what one native CAD file's BOM says,
 * version-bound to that file version.
 *
 * Core knows about CAD structure, native files and derived files, but not
 * about DWG, BricsCAD or one shop's naming. A snapshot is one drawing's own
 * rows plus its direct references; nested files are resolved through each
 * file's own snapshot, so a parent's copy cannot go stale when a child
 * changes. See `docs/connectors/cad-structure-snapshots.md`.
 *
 * Deliberately free of Node and database imports so the web and the connector
 * can import it, like the rest of this directory.
 */

/** The only snapshot schema version this server writes or accepts. */
export const CAD_FILE_STRUCTURE_SCHEMA_VERSION = 2 as const

/** The three kinds of BOM line a drawing can carry. CAD-neutral names. */
export const CAD_FILE_STRUCTURE_ROW_CLASSES = [
  'external',
  'library',
  'local',
] as const

export type CadFileStructureRowClass =
  (typeof CAD_FILE_STRUCTURE_ROW_CLASSES)[number]

/** Hard limits, enforced on write and documented in OpenAPI/connector guide. */
export const CAD_FILE_STRUCTURE_LIMITS = {
  maxRows: 20_000,
  maxReferences: 5_000,
  maxOccurrencePaths: 1_000,
  maxTokensPerPath: 64,
  maxDepth: 64,
  maxProperties: 500,
  maxSerializedBytes: 8 * 1024 * 1024,
  rowKey: 128,
  name: 1_000,
  label: 1_000,
  cadLine: 64,
  unit: 32,
  cadSystem: 200,
  generator: 200,
  itemNumber: 200,
  itemName: 1_000,
  occurrenceToken: 256,
  propertyKey: 128,
  propertyValue: 4_000,
  referencePath: 2_000,
  referenceFileName: 500,
} as const

/**
 * A non-blank string that is stored as sent: leading/trailing whitespace is
 * checked, not silently stripped, so a CAD-authored name stays verbatim.
 */
function nonBlank(max: number, label: string) {
  return z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0, `${label} must not be blank`)
}

const occurrencePathsSchema = z
  .array(
    z
      .array(nonBlank(CAD_FILE_STRUCTURE_LIMITS.occurrenceToken, 'token'))
      .min(1)
      .max(CAD_FILE_STRUCTURE_LIMITS.maxTokensPerPath),
  )
  .max(CAD_FILE_STRUCTURE_LIMITS.maxOccurrencePaths)

const propertiesSchema = z
  .record(
    nonBlank(CAD_FILE_STRUCTURE_LIMITS.propertyKey, 'property key'),
    z.string().max(CAD_FILE_STRUCTURE_LIMITS.propertyValue),
  )
  .refine(
    (value) =>
      Object.keys(value).length <= CAD_FILE_STRUCTURE_LIMITS.maxProperties,
    `At most ${CAD_FILE_STRUCTURE_LIMITS.maxProperties} properties`,
  )

/**
 * One BOM row as the CAD drawing names it.
 *
 * One nesting expression only: `parentRowKey` plus row order. A parent must
 * appear earlier in `rows`; the order is the display order and is never
 * recomputed from line numbers. `label` is the connector's finished human
 * label; `name` stays the CAD-authored component name verbatim.
 */
export const cadFileStructureRowSchema = z.strictObject({
  /** Stable only within this snapshot; the key `parentRowKey` naming uses. */
  rowKey: nonBlank(CAD_FILE_STRUCTURE_LIMITS.rowKey, 'rowKey'),
  /** CAD line number as the drawing shows it; never used to compute order. */
  cadLine: nonBlank(CAD_FILE_STRUCTURE_LIMITS.cadLine, 'cadLine').optional(),
  /**
   * `null` or absent = top-level. When present, the named row must appear
   * earlier in `rows` (validated by {@link validateCadFileStructure}).
   */
  parentRowKey: nonBlank(CAD_FILE_STRUCTURE_LIMITS.rowKey, 'parentRowKey')
    .nullable()
    .optional(),
  class: z.enum(CAD_FILE_STRUCTURE_ROW_CLASSES),
  /** Component name as the CAD authored it. */
  name: nonBlank(CAD_FILE_STRUCTURE_LIMITS.name, 'name'),
  /** Finished human label derived by the connector. */
  label: nonBlank(CAD_FILE_STRUCTURE_LIMITS.label, 'label'),
  /** Numeric quantity; the one numeric field, so nobody guesses decimal commas. */
  quantity: z
    .number()
    .refine(Number.isFinite, 'quantity must be a finite number')
    .gt(0)
    .lte(1_000_000_000),
  /** Optional unit for `quantity` (e.g. `m`); absent means a count. */
  unit: nonBlank(CAD_FILE_STRUCTURE_LIMITS.unit, 'unit').optional(),
  /**
   * Opaque occurrence tokens (DWG handles today; whatever the CAD has for
   * others). Plural because one row aggregates placed instances; unplaced = [].
   */
  occurrencePaths: occurrencePathsSchema,
  /** Free-form verbatim property values; core never parses or converts them. */
  properties: propertiesSchema.optional(),
  /** Only when the connector truly knows the PDM identity. */
  itemNumber: nonBlank(
    CAD_FILE_STRUCTURE_LIMITS.itemNumber,
    'itemNumber',
  ).optional(),
  itemName: nonBlank(CAD_FILE_STRUCTURE_LIMITS.itemName, 'itemName').optional(),
})

export type CadFileStructureRow = z.infer<typeof cadFileStructureRowSchema>

/**
 * A direct reference of the file: path as the drawing stores it, file name,
 * occurrence paths, and optionally the exact vault file row the connector had
 * on disk.
 */
export const cadFileStructureReferenceSchema = z.strictObject({
  path: nonBlank(CAD_FILE_STRUCTURE_LIMITS.referencePath, 'path'),
  fileName: nonBlank(CAD_FILE_STRUCTURE_LIMITS.referenceFileName, 'fileName'),
  occurrencePaths: occurrencePathsSchema,
  /** Exact `vault_files.id`; any version is fine (see the service). */
  fileId: z.string().uuid().optional(),
})

export type CadFileStructureReference = z.infer<
  typeof cadFileStructureReferenceSchema
>

/**
 * One file's structure snapshot.
 *
 * `rows` are in display order (parent before child); `references` are this
 * file's direct references only. Unknown keys are rejected on write so a
 * stale contract (`level`, `childRowKeys`, `pathInDrawing`, ...) fails loudly.
 */
export const cadFileStructureSchema = z.strictObject({
  schemaVersion: z.literal(CAD_FILE_STRUCTURE_SCHEMA_VERSION),
  /** Free label, e.g. `BricsCAD V27.1`, `FreeCAD 1.0`; never interpreted. */
  cadSystem: nonBlank(CAD_FILE_STRUCTURE_LIMITS.cadSystem, 'cadSystem'),
  /** Producer, e.g. `cascadia-bricscad-connector/1.5.15`. */
  generator: nonBlank(CAD_FILE_STRUCTURE_LIMITS.generator, 'generator'),
  rows: z
    .array(cadFileStructureRowSchema)
    .max(CAD_FILE_STRUCTURE_LIMITS.maxRows),
  references: z
    .array(cadFileStructureReferenceSchema)
    .max(CAD_FILE_STRUCTURE_LIMITS.maxReferences),
})

export type CadFileStructure = z.infer<typeof cadFileStructureSchema>

/** Why a reference did not resolve. Everything ambiguous stays unresolved. */
export type CadFileStructureReferenceFailure =
  | 'file-not-found'
  | 'file-deleted'
  | 'file-other-branch'
  | 'reference-not-found'
  | 'reference-ambiguous'

export const resolvedCadFileStructureReferenceSchema = z.strictObject({
  path: z.string(),
  fileName: z.string(),
  occurrencePaths: occurrencePathsSchema,
  /** What the connector sent; null for a path-only reference. */
  requestedFileId: z.string().uuid().nullable(),
  resolved: z.boolean(),
  /** Exact vault row when resolved; null when unresolved. */
  resolvedFileId: z.string().uuid().nullable(),
  itemId: z.string().uuid().nullable(),
  itemNumber: z.string().nullable(),
  itemName: z.string().nullable(),
  fileVersion: z.number().int().nullable(),
  reason: z
    .enum([
      'file-not-found',
      'file-deleted',
      'file-other-branch',
      'reference-not-found',
      'reference-ambiguous',
    ])
    .optional(),
})

export type ResolvedCadFileStructureReference = z.infer<
  typeof resolvedCadFileStructureReferenceSchema
>

/** One field-level issue, shaped like the API's `fieldErrors` entries. */
export interface CadFileStructureIssue {
  field: string
  message: string
  code: string
}

/**
 * Semantic checks the shape schema cannot express: row-key uniqueness and the
 * single nesting expression (`parentRowKey` names an earlier row, depth cap),
 * plus the serialized payload ceiling.
 *
 * Returns issues rather than throwing so the API can raise one
 * `ValidationError` with stable per-field codes and tests can assert them.
 * An empty array means the snapshot is acceptable.
 */
export function validateCadFileStructure(
  snapshot: CadFileStructure,
): Array<CadFileStructureIssue> {
  const issues: Array<CadFileStructureIssue> = []

  let serializedBytes = 0
  try {
    // TextEncoder (not Node's Buffer) keeps this module importable by the web
    // and by the connector-facing bundles.
    serializedBytes = new TextEncoder().encode(JSON.stringify(snapshot)).length
  } catch {
    serializedBytes = Number.POSITIVE_INFINITY
  }
  if (serializedBytes > CAD_FILE_STRUCTURE_LIMITS.maxSerializedBytes) {
    issues.push({
      field: 'snapshot',
      message: `Structure snapshot is larger than ${CAD_FILE_STRUCTURE_LIMITS.maxSerializedBytes} bytes`,
      code: 'SNAPSHOT_TOO_LARGE',
    })
  }

  const indexByKey = new Map<string, number>()
  for (let i = 0; i < snapshot.rows.length; i++) {
    const row = snapshot.rows[i]!
    if (indexByKey.has(row.rowKey)) {
      issues.push({
        field: `rows[${i}].rowKey`,
        message: `Duplicate rowKey '${row.rowKey}'`,
        code: 'DUPLICATE_ROW_KEY',
      })
    } else {
      indexByKey.set(row.rowKey, i)
    }
  }

  const depthOf: Array<number> = []
  for (let i = 0; i < snapshot.rows.length; i++) {
    const row = snapshot.rows[i]!
    const parentKey = row.parentRowKey ?? null
    if (parentKey === null) {
      depthOf[i] = 0
      continue
    }
    const parentIndex = indexByKey.get(parentKey)
    if (parentIndex === undefined) {
      issues.push({
        field: `rows[${i}].parentRowKey`,
        message: `parentRowKey '${parentKey}' does not name a row in this snapshot`,
        code: 'PARENT_ROW_NOT_FOUND',
      })
      depthOf[i] = 0
      continue
    }
    if (parentIndex >= i) {
      issues.push({
        field: `rows[${i}].parentRowKey`,
        message: `parentRowKey '${parentKey}' must name an earlier row; row order is the display order`,
        code: 'PARENT_ROW_AFTER_CHILD',
      })
      depthOf[i] = 0
      continue
    }
    const depth = (depthOf[parentIndex] ?? 0) + 1
    depthOf[i] = depth
    if (depth > CAD_FILE_STRUCTURE_LIMITS.maxDepth) {
      issues.push({
        field: `rows[${i}].parentRowKey`,
        message: `Nesting is deeper than ${CAD_FILE_STRUCTURE_LIMITS.maxDepth} levels`,
        code: 'NESTING_TOO_DEEP',
      })
    }
  }

  return issues
}

/**
 * Cheap read-side guard for stored/foreign JSON: shape only (the write path
 * has already validated semantics). A value failing this is treated as
 * unsupported/absent by consumers rather than crashing them.
 */
export function isCadFileStructure(value: unknown): value is CadFileStructure {
  return cadFileStructureSchema.safeParse(value).success
}

/**
 * Rewrite the `references[].fileId` values whose row is part of a copy set.
 *
 * Used when file rows are copied (change-order working copy, part revision,
 * design clone): a reference to a copied file must follow the copy, the same
 * way `derivativeSourceFileId` does. An id outside the map keeps its recorded
 * value so the chain still reaches a row that exists. Pure, shared by the API
 * and the worker.
 */
export function remapCadFileStructureReferenceFileIds(
  snapshot: CadFileStructure,
  idMap: ReadonlyMap<string, string>,
): CadFileStructure {
  const references = snapshot.references.map((reference) => {
    const mapped = reference.fileId ? idMap.get(reference.fileId) : undefined
    if (mapped === undefined || mapped === reference.fileId) return reference
    return { ...reference, fileId: mapped }
  })
  const changed = references.some(
    (reference, index) => reference !== snapshot.references[index],
  )
  if (!changed) return snapshot
  return { ...snapshot, references }
}
