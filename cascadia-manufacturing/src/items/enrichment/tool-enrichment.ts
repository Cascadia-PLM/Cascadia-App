// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How a `Tool` is auto-filled from a dropped link or image: its system
 * prompt, its field schemas, and the subtype → capabilities validation.
 * Registered into core's enrichment registry (`registerEnrichableItemType`),
 * which knows nothing of the type.
 */

import { z } from 'zod'
import type { ItemEnrichmentType } from '@/items/enrichment/enrich-item'
import type { KnownToolSubtype } from '@/items/types/tool'
import {
  MAX_ENRICHMENT_ATTRIBUTES,
  pickValidFields,
  registerEnrichableItemType,
  scalarString,
} from '@/items/enrichment/enrich-item'
import { CAPABILITY_SCHEMAS, TOOL_SUBTYPES } from '@/items/types/tool'

const TOOL_SUBTYPE_KEYS = Object.keys(TOOL_SUBTYPES) as [
  KnownToolSubtype,
  ...Array<KnownToolSubtype>,
]

function isKnownToolSubtype(value: string): value is KnownToolSubtype {
  return Object.hasOwn(TOOL_SUBTYPES, value)
}

/**
 * Per-field schemas matching the Tool form's field types. `toolSubtype` is
 * held to the catalog: the form's selector offers exactly those keys, so a
 * value outside them would sit in state with nothing to show for it.
 */
const toolFieldSchemas = {
  name: z.string().min(1).max(200),
  toolType: z.enum(['manufacturing', 'quality', 'utility']),
  toolSubtype: z.enum(TOOL_SUBTYPE_KEYS),
  manufacturer: scalarString.pipe(z.string().max(200)),
  model: scalarString.pipe(z.string().max(200)),
  location: scalarString.pipe(z.string().max(500)),
  notes: scalarString.pipe(z.string().max(5000)),
} satisfies Record<string, z.ZodTypeAny>

/**
 * One line per subtype with a capabilities schema, listing its keys and value
 * shapes — read off the schemas themselves, so the prompt cannot drift from
 * what `pickValidCapabilities` will accept.
 */
const CAPABILITY_HINTS = Object.entries(CAPABILITY_SCHEMAS)
  .flatMap(([subtype, schema]) => {
    if (!(schema instanceof z.ZodObject)) return []
    const shape = schema.shape as Record<string, z.ZodTypeAny>
    const keys = Object.entries(shape).map(
      ([key, field]) => `${key}: ${describeZodType(field)}`,
    )
    return [`  ${subtype}: ${keys.join('; ')}`]
  })
  .join('\n')

/** A compact value-shape hint for one capability field. */
function describeZodType(schema: z.ZodTypeAny): string {
  let inner: z.ZodTypeAny = schema
  while (
    inner instanceof z.ZodOptional ||
    inner instanceof z.ZodNullable ||
    inner instanceof z.ZodDefault
  ) {
    inner = inner.unwrap() as z.ZodTypeAny
  }
  if (inner instanceof z.ZodTuple) {
    const items = inner.def.items as ReadonlyArray<z.ZodTypeAny>
    return `[${items.map(describeZodType).join(', ')}]`
  }
  if (inner instanceof z.ZodArray) {
    return `${describeZodType(inner.def.element as z.ZodTypeAny)}[]`
  }
  if (inner instanceof z.ZodEnum) {
    return (inner.options as ReadonlyArray<unknown>).map(String).join(' | ')
  }
  if (inner instanceof z.ZodUnion) {
    return (inner.options as ReadonlyArray<z.ZodTypeAny>)
      .map(describeZodType)
      .join(' | ')
  }
  if (inner instanceof z.ZodLiteral) {
    return Array.from(inner.values as Iterable<unknown>)
      .map(String)
      .join(' | ')
  }
  if (inner instanceof z.ZodBoolean) return 'true | false'
  if (inner instanceof z.ZodNumber) return 'number'
  if (inner instanceof z.ZodString) return 'string'
  return 'value'
}

const TOOL_SYSTEM_PROMPT = `You extract structured information about a single tool, machine, or piece of equipment from a source: the text of a web page (a manufacturer product page or spec sheet), one or more images (a photo of the machine, its nameplate or rating plate, a spec sheet page, or a listing screenshot), or both.

Return ONLY valid JSON (no markdown fences) in exactly this shape:
{
  "fields": {
    "name": "concise tool/machine name",
    "toolSubtype": "one of the subtypes listed below",
    "toolType": "manufacturing" | "quality" | "utility" (only when no listed subtype fits),
    "manufacturer": "brand / maker",
    "model": "model number or name",
    "location": "only if the source states one — usually omit",
    "notes": "brief free-form notes"
  },
  "capabilities": { "key": value },
  "customAttributes": { "label": "value" }
}

Guidance:
- toolSubtype MUST be one of: ${TOOL_SUBTYPE_KEYS.join(', ')}. Choose the closest; omit it if none fits.
- capabilities: only for the subtypes below, using exactly these keys and value shapes. Omit keys the source does not state.
${CAPABILITY_HINTS}
- Units: lengths in mm, temperatures in °C, spindle and motor speeds in RPM, power in W; tuples are JSON arrays in the order given.
- Only include a field when the source clearly supports it. OMIT anything you are unsure about.
- Transcribe printed identifiers (model numbers, ratings) exactly as written.
- Put work area, power, accuracy, weight, and other specs that have no capabilities key into customAttributes (short human labels).
- Limit customAttributes to at most ${MAX_ENRICHMENT_ATTRIBUTES} of the most useful entries.
- If the source has no relevant tool information, return {"fields":{},"capabilities":{},"customAttributes":{}}.`

/**
 * Capabilities for a known subtype, validated key by key against that
 * subtype's schema — the same schema the Tool item validates on save, so
 * nothing suggested here can fail there.
 */
function pickValidCapabilities(
  subtype: KnownToolSubtype,
  raw: unknown,
): Record<string, unknown> | undefined {
  const schema = CAPABILITY_SCHEMAS[subtype]
  if (!(schema instanceof z.ZodObject)) return undefined
  const shape = schema.shape as Record<string, z.ZodTypeAny>
  return pickValidFields(shape, raw)
}

/** The Tool enrichment. Exported so its validation can be tested directly. */
export const toolEnrichment: ItemEnrichmentType = {
  systemPrompt: TOOL_SYSTEM_PROMPT,
  pick: (parsed) => {
    const fields = pickValidFields(toolFieldSchemas, parsed?.fields)
    const subtype = fields.toolSubtype
    let capabilities: Record<string, unknown> | undefined
    if (typeof subtype === 'string' && isKnownToolSubtype(subtype)) {
      // The catalog decides which group a subtype belongs to — the form
      // derives it the same way — so a model that files a cnc_mill under
      // "quality" is overruled rather than left to disagree with its own
      // subtype.
      fields.toolType = TOOL_SUBTYPES[subtype].toolType
      capabilities = pickValidCapabilities(subtype, parsed?.capabilities)
    }
    return { fields, ...(capabilities ? { capabilities } : {}) }
  },
}

/** Make `Tool` enrichable. Idempotent; call before the app is imported. */
export function registerToolEnrichment(): void {
  registerEnrichableItemType('Tool', toolEnrichment)
}
