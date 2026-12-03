// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Well-known lifecycle definition IDs.
 * These IDs are used in both code registration and seed scripts
 * to ensure consistent linkage between item types and their lifecycles.
 *
 * Each item type should have exactly one lifecycle assigned by default.
 */
export const LIFECYCLE_IDS = {
  // Driven lifecycles (controlled by ECOs)
  part: '00000000-0000-4000-8000-000000000100',
  document: '00000000-0000-4000-8000-000000000101',
  // Held by module packages — do not reuse them: '...105', '...107' and
  // '...108' (requirements: requirement, test plan, test case); '...115' and
  // '...116' (system architecture: system elements, interfaces).

  // Driving lifecycles (ECO workflows that control Driven lifecycles)
  changeOrder: '00000000-0000-4000-8000-000000000102',
  flexibleChangeOrder: '00000000-0000-4000-8000-000000000103',

  // Free lifecycles (self-controlled, no ECO required)
  task: '00000000-0000-4000-8000-000000000106',
  workInstruction: '00000000-0000-4000-8000-000000000109',
  issue: '00000000-0000-4000-8000-000000000110',
  tool: '00000000-0000-4000-8000-000000000111',
  // NOTE: '...112' is claimed by ChangeOrderService.test.ts as its private
  // ECO test workflow id — do not reuse it for real lifecycles.
  physicalPart: '00000000-0000-4000-8000-000000000113',
  workOrder: '00000000-0000-4000-8000-000000000114',
} as const

// There was a second map here, `ITEM_TYPE_LIFECYCLES`, calling itself "the
// source of truth for which lifecycle each item type uses". Nothing imported
// it, and the answer it gave was a copy of the `lifecycleDefinitionId` each
// entry in ITEM_TYPE_DEFINITIONS already carries — which is the real source,
// and the one an admin's runtime config overrides.
