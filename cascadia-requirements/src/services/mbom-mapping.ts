// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * This module's meeting point with manufacturing: what gap analysis needs to
 * know about a design's EBOM→MBOM mapping.
 *
 * Gap analysis reports an engineering part no manufacturing BOM was derived
 * from, and a manufacturing item with no engineering source. Whether those
 * mappings exist is manufacturing's knowledge, not this module's — so the
 * question is asked through this registry, and the composition root joins it
 * to whatever answers (`cascadia-app/src/modules.server.ts`). Neither side
 * imports the other. With no provider there is no manufacturing BOM as far
 * as gap analysis can tell: it reports no mapping gaps and zero coverage.
 */

export interface MbomMapping {
  /** Whether the design has a manufacturing BOM its parts should map to. */
  hasMbom: boolean
  /** Of the parts asked about, those a manufacturing item derives from. */
  mappedPartIds: ReadonlySet<string>
  /** Of the parts asked about, those that name an engineering source. */
  linkedToSourceIds: ReadonlySet<string>
}

export type MbomMappingProvider = (
  designId: string,
  partIds: Array<string>,
) => Promise<MbomMapping>

let provider: MbomMappingProvider | null = null

/** Say how gap analysis learns a design's EBOM→MBOM mapping. */
export function registerMbomMapping(next: MbomMappingProvider | null): void {
  provider = next
}

/** The mapping, or null when nothing in the deployment knows of one. */
export async function mbomMappingFor(
  designId: string,
  partIds: Array<string>,
): Promise<MbomMapping | null> {
  return provider ? provider(designId, partIds) : null
}
