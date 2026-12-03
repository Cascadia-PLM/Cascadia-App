// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The traceability edge types, named so services import a constant rather
 * than spell a string. Their catalog entries are registered in
 * `definitions.ts`. Stored strings are never renamed: `VERIFIED_BY` reads
 * backwards from its storage direction (the test case is the source) and
 * stays that way.
 */
export const SATISFIES_RELATIONSHIP = 'SATISFIES' // Part/Software/Document → Requirement
export const ALLOCATED_TO_RELATIONSHIP = 'ALLOCATED_TO' // Requirement → item
export const VERIFIED_BY_RELATIONSHIP = 'VERIFIED_BY' // TestCase → Requirement
export const VALIDATES_RELATIONSHIP = 'VALIDATES' // TestCase → Part
export const DERIVES_FROM_RELATIONSHIP = 'DERIVES_FROM' // Requirement → Requirement
export const EVIDENCES_RELATIONSHIP = 'Evidences' // PhysicalPart → Requirement
