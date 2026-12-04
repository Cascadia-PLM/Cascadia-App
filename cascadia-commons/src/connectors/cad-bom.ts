// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'

/**
 * The CAD-neutral `CAD_BOM` contract: local CAD parts that are not PDM items.
 *
 * A drawing's BOM is made of two kinds of line. Resolved parts — the ones an
 * XREF binds to a Cascadia item — are ordinary `BOM` relationship edges and
 * stay that way. The rest are **local parts**: components that exist in the
 * drawing but not in the PDM. Creating a virtual item for each of them would
 * consume item numbers for things that will never be released, and would
 * replace the name the CAD authored with a PDM designation.
 *
 * So the connector reports them as data on the assembly item instead, in the
 * item's `attributes` JSON under {@link CAD_BOM_ATTRIBUTE}. No schema change,
 * no new endpoint, no item numbers consumed, and the CAD name survives
 * verbatim. Consumers render the rows as they arrive; the connector is the
 * only writer.
 *
 * The contract is deliberately CAD-neutral: it names the fields any connector
 * can read from a drawing (`CadName`, `Quantity`, `Type`, `Properties`), not
 * the API of any one CAD system. Values are strings, because a drawing file's
 * properties are strings and converting them would silently lose the text the
 * CAD showed. See `docs/connectors/cad-bom.md` for the connector-facing guide.
 */

/** The `attributes` key the connector writes the local-part rows to. */
export const CAD_BOM_ATTRIBUTE = 'CAD_BOM'

/**
 * The columns a consumer shows by default, in order.
 *
 * `Name` is first and is never hideable — it is the row's identity. The rest
 * are the mechanical properties a workshop table usually wants: a consumer
 * shows a property column when its rows carry that key, and may offer the
 * others behind a column menu. The connector does not know about this list;
 * it is the consumer's default, not part of the wire format.
 */
export const CAD_BOM_DEFAULT_COLUMNS = [
  'Name',
  'Type',
  'Qty',
  'Subcategory',
  'Size',
  'Thickness',
  'Standard',
  'Material',
] as const

/**
 * One local CAD part, exactly as the connector reported it.
 *
 * Every value is a string and stays one: `Quantity: "2.0"` is not re-parsed,
 * `Line: "10"` is not renumbered. Fields other than `CadName` are optional
 * because not every CAD reads every property — absent means the connector
 * had nothing, not that the consumer may invent something.
 */
export interface CadBomRow {
  /** The connector's own line number. Preserved; it is also the default order. */
  Line?: string
  /** The component name as the CAD authored it. A row without one is not a row. */
  CadName: string
  /** Quantity text, verbatim — never parsed, so a unit or format is not lost. */
  Quantity?: string
  /** The part type, when the connector read one. */
  Type?: string
  /**
   * The part's mechanical properties, verbatim. The key set is free-form: the
   * connector publishes whatever the CAD component carries, a consumer shows
   * the keys its rows have, and neither side hard-codes the list.
   */
  Properties?: Record<string, string>
  /** Reserved: `local` marks a row as a local CAD part with no PDM item. */
  Source?: 'local'
}

/**
 * A string field that tolerates a missing key or a non-string value by leaving
 * the field out. It never coerces: a number `2` is not turned into `"2"` — the
 * contract says the connector writes strings, and a consumer that sees
 * something else must not invent a value for it.
 */
const optionalText = z.string().optional().catch(undefined)

/**
 * The mechanical properties, reduced to their string entries.
 *
 * A malformed value — a string, an array, a number — omits the whole field
 * rather than failing the row, and a single non-string entry is dropped rather
 * than stringified. Order is preserved because the connector's property order
 * is the only statement anyone made about it.
 */
const propertiesSchema = z
  .record(z.string(), z.unknown())
  .transform((value) => {
    const properties: Record<string, string> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === 'string') properties[key] = entry
    }
    return properties
  })
  .optional()
  .catch(undefined)

/**
 * One row, reduced to the contract's fields.
 *
 * Unknown fields are stripped, not rejected: the contract evolves additively,
 * and a consumer that does not know a field must still read the row. The
 * output object is built explicitly so absent fields stay absent instead of
 * appearing as `undefined` keys.
 */
const cadBomRowSchema = z
  .object({
    Line: optionalText,
    CadName: z.string(),
    Quantity: optionalText,
    Type: optionalText,
    Properties: propertiesSchema,
    Source: z.literal('local').optional().catch(undefined),
  })
  .transform((row): CadBomRow => {
    const parsed: CadBomRow = { CadName: row.CadName }
    if (row.Line !== undefined) parsed.Line = row.Line
    if (row.Quantity !== undefined) parsed.Quantity = row.Quantity
    if (row.Type !== undefined) parsed.Type = row.Type
    if (row.Properties !== undefined) parsed.Properties = row.Properties
    if (row.Source !== undefined) parsed.Source = row.Source
    return parsed
  })

/**
 * The `CAD_BOM` value from either the item's `attributes` map or the raw
 * value itself. The raw form matters to connectors and tests that already hold
 * the parsed JSON; the map form is what an item read returns.
 */
function rawCadBomValue(
  attributes: Record<string, unknown> | null | undefined,
): unknown {
  const source: unknown = attributes
  if (source === null || source === undefined) return undefined
  if (Array.isArray(source)) return source
  if (typeof source === 'string') return source
  if (typeof source === 'object') {
    return (source as Record<string, unknown>)[CAD_BOM_ATTRIBUTE]
  }
  return undefined
}

/**
 * The raw entries of a `CAD_BOM` value.
 *
 * The connector writes a JSON array. An attribute edited by hand (which the
 * contract forbids, and the web hides the key to prevent) can hold the JSON
 * text of one, so that is accepted too; anything that is not an array is
 * treated as no rows.
 */
function cadBomEntries(value: unknown): Array<unknown> {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * The local-part rows on one item, in the order the connector wrote them.
 *
 * Accepts the item's `attributes` map or the raw `CAD_BOM` value. Absent,
 * malformed, or partly malformed input yields the rows that are readable and
 * never throws: the attribute is free-form JSON, and a bad row must not take
 * the section down. Rows without a non-blank `CadName` are skipped — a name is
 * the row's identity, and its absence is the one thing a row cannot survive.
 */
export function parseCadBom(
  attributes: Record<string, unknown> | null | undefined,
): Array<CadBomRow> {
  const rows: Array<CadBomRow> = []
  for (const entry of cadBomEntries(rawCadBomValue(attributes))) {
    const parsed = cadBomRowSchema.safeParse(entry)
    if (!parsed.success) continue
    if (parsed.data.CadName.trim() === '') continue
    rows.push(parsed.data)
  }
  return rows
}

/** A plain decimal: optional sign, digits, optional fraction. No exponents, no units. */
const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/

/**
 * Display text for a value the connector wrote: a plain decimal loses its
 * trailing fraction zeros (`"2.000000"` -> `"2"`, `"88.900000"` -> `"88.9"`),
 * and every other value is returned verbatim.
 *
 * This is a display helper only. The stored value is never rewritten — a row
 * parsed from `"2.000000"` still holds `"2.000000"`, so a later save or export
 * sees exactly what the connector wrote.
 */
export function cadBomNumberText(value: string): string {
  if (!PLAIN_DECIMAL.test(value)) return value
  return value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
}
