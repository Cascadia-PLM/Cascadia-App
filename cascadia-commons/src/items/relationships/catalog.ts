// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The relationship catalog: one entry per edge type the application reasons
 * about, declaring what it joins and how it behaves.
 *
 * `item_relationships.relationship_type` is an unvalidated string, and until
 * this module four vocabularies named the same edges without consulting each
 * other: the service constants that are actually stored, a SysML catalog
 * nothing read, the suggestions in the new-relationship dialog, and the
 * per-type UI configs. The catalog is the one place an edge type's identity
 * lives — the stored string, its endpoints and direction, which end answers
 * for it under the edit lock, whether its claim can go stale, and its SysML
 * name — and everything that needs one of those facts derives it from here.
 *
 * Only the types the application gives meaning to are listed. An uncataloged
 * string stays legal: users define their own reference edges, and nothing
 * here restricts them. For a cataloged type, though, the relationship service
 * refuses an edge whose ends are the wrong item types, because a `SATISFIES`
 * stored backwards is not a different claim, it is a claim no reader finds.
 *
 * Stored strings are never renamed. `VERIFIED_BY` reads backwards from its
 * storage direction (the test case is the source) and stays that way; the
 * label and description carry the reading, not the value.
 *
 * Shared by the api (validation, the edit guard, suspect links, the SysML
 * serializer) and the web (the relationship pickers), so it imports nothing.
 */

/**
 * Which end of an edge answers for it under the edit-lock policy.
 *
 * `source`: the edge is the source item's own structure, as a BOM line is the
 * parent's. `target-when-source-exempt`: a traceability claim whose source may
 * carry a Free lifecycle (a test case) sends the rule to its other end when
 * the source is branch-protection exempt, so every trace link write answers to
 * some versioned end — see `items/traceability-relationships.ts` in the api.
 */
export type RelationshipGuardEnd = 'source' | 'target-when-source-exempt'

export interface RelationshipCatalogEntry {
  /** The stored `relationship_type` string. */
  value: string
  /** How the edge reads from its source: "Satisfies", "Verified by". */
  label: string
  /** One sentence, in the source item's voice. */
  description: string
  /** Item types the edge may run from. */
  sourceTypes: ReadonlyArray<string>
  /** Item types the edge may run to. */
  targetTypes: ReadonlyArray<string>
  guardEnd: RelationshipGuardEnd
  /** The claim can go stale when either end revises — see trace-affirmation. */
  suspectable: boolean
  /** A structural (tree) edge, like `BOM`; joins conflict signatures. */
  composite: boolean
  /** The SysML v2 relationship this serializes as, when it has one. */
  sysmlName?: string
  /**
   * The edges of this type form a tree: the relationship service refuses one
   * that would close a loop. For a composite type whose readers walk it.
   */
  acyclic?: boolean
  /**
   * A named family the graph draws alike — one colour and line style for
   * every edge type that carries it. Unset draws as a plain relationship.
   */
  family?: string
}

/**
 * Core catalogs no edge type of its own today: `BOM` and the other structural
 * edges predate the catalog and are handled by name where they are read.
 * Every entry is a module package's, added with `registerRelationshipType`.
 */
const CATALOG: Array<RelationshipCatalogEntry> = []

/**
 * Every cataloged edge type: core's, then each module package's in the order
 * they registered. Read it when it is needed rather than copying it — the
 * array is the live one.
 */
export const RELATIONSHIP_CATALOG: ReadonlyArray<RelationshipCatalogEntry> =
  CATALOG

const BY_VALUE = new Map<string, RelationshipCatalogEntry>(
  CATALOG.map((entry) => [entry.value, entry]),
)

/**
 * Add an edge type a module package owns. Called from the package's
 * definitions file, before anything derives a set from the catalog.
 */
export function registerRelationshipType(
  entry: RelationshipCatalogEntry,
): void {
  if (BY_VALUE.has(entry.value)) {
    throw new Error(`Relationship type "${entry.value}" is already cataloged`)
  }
  CATALOG.push(entry)
  BY_VALUE.set(entry.value, entry)
}

/**
 * Let an existing edge type run from or to more item types — a module's own,
 * as when system elements become something a requirement is allocated to.
 * The entry is replaced, not mutated, so a reader holding the old one keeps a
 * consistent value.
 */
export function extendRelationshipEnds(
  value: string,
  ends: {
    sourceTypes?: ReadonlyArray<string>
    targetTypes?: ReadonlyArray<string>
  },
): void {
  const index = CATALOG.findIndex((entry) => entry.value === value)
  const current = CATALOG[index]
  if (!current) {
    throw new Error(`Relationship type "${value}" is not cataloged`)
  }
  const next: RelationshipCatalogEntry = {
    ...current,
    sourceTypes: [
      ...new Set([...current.sourceTypes, ...(ends.sourceTypes ?? [])]),
    ],
    targetTypes: [
      ...new Set([...current.targetTypes, ...(ends.targetTypes ?? [])]),
    ],
  }
  CATALOG[index] = next
  BY_VALUE.set(value, next)
}

/** The catalog entry for a stored string, or undefined for a user-defined type. */
export function catalogEntry(
  relationshipType: string,
): RelationshipCatalogEntry | undefined {
  return BY_VALUE.get(relationshipType)
}

export function isCatalogedRelationshipType(relationshipType: string): boolean {
  return BY_VALUE.has(relationshipType)
}

/** The cataloged edges an item of `itemType` may be the source of. */
export function catalogEntriesFrom(
  itemType: string,
): Array<RelationshipCatalogEntry> {
  return RELATIONSHIP_CATALOG.filter((entry) =>
    entry.sourceTypes.includes(itemType),
  )
}

/** The cataloged edges an item of `itemType` may be the target of. */
export function catalogEntriesInto(
  itemType: string,
): Array<RelationshipCatalogEntry> {
  return RELATIONSHIP_CATALOG.filter((entry) =>
    entry.targetTypes.includes(itemType),
  )
}

/** The stored strings of every entry `predicate` admits. */
export function catalogValues(
  predicate: (entry: RelationshipCatalogEntry) => boolean,
): ReadonlySet<string> {
  return new Set(
    RELATIONSHIP_CATALOG.filter(predicate).map((entry) => entry.value),
  )
}

/**
 * Why an edge's ends do not fit its cataloged type, or null when they do (or
 * when the type is not cataloged, which the catalog does not police).
 */
export function catalogEndMismatch(
  relationshipType: string,
  sourceItemType: string,
  targetItemType: string,
): string | null {
  const entry = BY_VALUE.get(relationshipType)
  if (!entry) return null
  const sourceOk = entry.sourceTypes.includes(sourceItemType)
  const targetOk = entry.targetTypes.includes(targetItemType)
  if (sourceOk && targetOk) return null
  return (
    `${entry.value} runs ${entry.sourceTypes.join('/')} → ${entry.targetTypes.join('/')}, ` +
    `not ${sourceItemType} → ${targetItemType}`
  )
}
