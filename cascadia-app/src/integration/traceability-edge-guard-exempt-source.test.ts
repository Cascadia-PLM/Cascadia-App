// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which end of a traceability edge answers to branch protection, when the
 * source is another module's Free-lifecycle type
 *
 * Data-integrity gate. A traceability link write must answer to some end's
 * edit rule and never be ungated. The rule normally sits on the source; a
 * source that is exempt from branch protection (a Free lifecycle) would make
 * that no rule at all, so for the edges that reach a requirement the rule
 * moves to the requirement end. The exempt source worth pinning is a work
 * order — Manufacturing's type on Requirements' edge — which neither package
 * can name alone.
 *
 * Run: npx vitest run cascadia-app/src/integration/traceability-edge-guard-exempt-source.test.ts
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TestDatabase } from '@/__tests__/helpers/db'
import { resolveEdgeGuardEnd } from '@/items/traceability-relationships'
import { seedWorkOrderLifecycle } from '@/manufacturing/testing/lifecycles'
import '@/items/registerItemTypes.server'

describe('the edge guard for an exempt source of another module', () => {
  const testDb = new TestDatabase()

  beforeAll(async () => {
    await testDb.setup()
    // A Free lifecycle this suite can rely on: the shared default seed is
    // first-writer-wins, and other suites re-link the Free types.
    await seedWorkOrderLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  it('sends the rule to the requirement end for a work order, and only on a requirement edge', async () => {
    expect(await resolveEdgeGuardEnd('WorkOrder', 'VERIFIED_BY')).toBe('target')
    // Not exempt, so the rule stays where it was.
    expect(await resolveEdgeGuardEnd('Part', 'SATISFIES')).toBe('source')
    // An edge with no requirement end keeps answering to its source even when
    // the source is exempt.
    expect(await resolveEdgeGuardEnd('WorkOrder', 'BOM')).toBe('source')
  })
})
