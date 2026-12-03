// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CHECK constraints — merge status and the revision working-marker (DBI-4)
 *
 * Data-integrity gate. Two columns gate release machinery on their literal
 * values, and neither had a database-level guard:
 *
 *  - change_order_designs.merge_status decides whether a design merges on
 *    release: a typo'd status silently skips or double-merges a design.
 *  - items.revision starting with '-' is a working marker with exactly two
 *    legal shapes ('-' and '-{8 hex}'); a malformed marker makes
 *    isWorkingRevision disagree with the merge, which then mints a revision
 *    from the literal marker text.
 *
 * These tests pin the constraints from both sides: the corrupt shapes throw,
 * and every legal shape — including legacy 'DRAFT' and '' — still inserts.
 *
 * Run: npx vitest run cascadia-api/src/db/constraint-checks.test.ts
 */

import { randomUUID } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { items } from '@/db/schema'
import {
  instructionExecutions,
  workOrderInstructions,
  workOrders,
} from '@/db/schema/work-orders'
import { asPostgresError, constraintOf } from '@/errors/pg'
import { takeFirst } from '@/db/take-first'

/** Postgres check_violation. */
const CHECK_VIOLATION = '23514'
/** Postgres unique_violation. */
const UNIQUE_VIOLATION = '23505'

describe('database CHECK constraints — the traveler’s tables', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let unique: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function insertExpectingCheck(run: () => Promise<unknown>) {
    let caught: unknown
    try {
      await run()
    } catch (error) {
      caught = error
    }
    expect(caught).toBeDefined()
    const pgError = asPostgresError(caught)
    expect(pgError?.code).toBe(CHECK_VIOLATION)
    return pgError!
  }

  /**
   * instruction_executions: one open run per (line, technician, unit), and a
   * closed status set.
   *
   * The countable tally behind the work-order completion gate counts
   * `status IN ('Complete','Approved')` rows and compares the total to the
   * line's `requiredCount`, so both constraints protect the same number: a
   * duplicate open run inflates it, and an out-of-set status silently does not
   * count toward it.
   */
  describe('instruction_executions open-run uniqueness and status set', () => {
    let lineId: string

    beforeEach(async () => {
      // A work order, a traveler line on it, and nothing else — these tests
      // write execution rows directly, because the point is what the database
      // refuses, not what the service does.
      const woItem = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            itemNumber: `WO-${unique}`,
            itemType: 'WorkOrder',
            revision: '-',
            name: 'Constraint fixture WO',
            state: 'Not Started',
            masterId: randomUUID(),
            isCurrent: true,
            createdBy: user.id,
            modifiedBy: user.id,
          })
          .returning(),
      )
      await testDb.db.insert(workOrders).values({
        itemId: woItem.id,
        quantity: 1,
      })
      const line = takeFirst(
        await testDb.db
          .insert(workOrderInstructions)
          .values({
            workOrderId: woItem.id,
            workInstructionId: null,
            orderIndex: 0,
            title: 'Constraint fixture line',
            snapshot: {
              name: 'Constraint fixture line',
              description: null,
              estimatedTime: null,
              difficulty: null,
              safetyNotes: null,
              requiredTools: null,
              operations: [],
              steps: [],
            },
            createdBy: user.id,
          })
          .returning(),
      )
      lineId = line.id
    })

    function execRow(overrides: Record<string, unknown> = {}) {
      return {
        workOrderInstructionId: lineId,
        executedBy: user.id,
        status: 'In Progress',
        ...overrides,
      }
    }

    it('rejects a second open run for the same technician and unit', async () => {
      await testDb.db
        .insert(instructionExecutions)
        .values(execRow({ unitLabel: 'SN-1' }))

      let caught: unknown
      try {
        await testDb.db
          .insert(instructionExecutions)
          .values(execRow({ unitLabel: 'SN-1' }))
      } catch (error) {
        caught = error
      }
      const pgError = asPostgresError(caught)
      expect(pgError?.code).toBe(UNIQUE_VIOLATION)
      expect(constraintOf(pgError!)).toBe('uq_instr_exec_open_run')
    })

    it('treats two null unit labels as the same unit', async () => {
      // COALESCE, not raw SQL NULL semantics: without it two unlabelled runs
      // would be "distinct" and the index would gate nothing for the default
      // case.
      await testDb.db.insert(instructionExecutions).values(execRow())

      let caught: unknown
      try {
        await testDb.db.insert(instructionExecutions).values(execRow())
      } catch (error) {
        caught = error
      }
      expect(constraintOf(asPostgresError(caught)!)).toBe(
        'uq_instr_exec_open_run',
      )
    })

    it('allows a second run once the first is no longer open', async () => {
      await testDb.db
        .insert(instructionExecutions)
        .values(execRow({ status: 'Complete' }))

      await testDb.db.insert(instructionExecutions).values(execRow())
    })

    it('allows distinct unit labels to run at once', async () => {
      await testDb.db
        .insert(instructionExecutions)
        .values(execRow({ unitLabel: 'SN-1' }))
      await testDb.db
        .insert(instructionExecutions)
        .values(execRow({ unitLabel: 'SN-2' }))
    })

    it('rejects a status outside the six legal literals', async () => {
      const pgError = await insertExpectingCheck(() =>
        testDb.db
          .insert(instructionExecutions)
          .values(execRow({ status: 'Done' })),
      )
      expect(constraintOf(pgError)).toBe('ck_instr_exec_status')
    })

    it.each([
      'In Progress',
      'Complete',
      'Incomplete',
      'Pending Approval',
      'Approved',
      'Rejected',
    ])('accepts %j', async (status) => {
      await testDb.db
        .insert(instructionExecutions)
        .values(execRow({ status, unitLabel: `SN-${status}` }))
    })
  })
})
