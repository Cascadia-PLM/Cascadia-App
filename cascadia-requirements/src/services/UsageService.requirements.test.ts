// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * UsageService — what this module's type handlers contribute to the SysML v2
 * Definition/Usage pattern: the SysML types of Requirement, TestPlan and
 * TestCase, the Requirement inheritance policy, and its usage-only field.
 * Split from core's `UsageService.test.ts`.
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
import { eq } from 'drizzle-orm'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { items, programs } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'
import { DesignService } from '@/services/DesignService'
import { UsageService } from '@/services/UsageService'
import '@/items/registerItemTypes.server'

describe('UsageService with Requirements types', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Test Program',
          code: `PROG-${Date.now()}`,
          createdBy: user.id,
        })
        .returning(),
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Test Design',
        code: `DESIGN-${Date.now()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  describe('getSysmlType', () => {
    it('returns RequirementDefinition for Requirement definition', () => {
      expect(UsageService.getSysmlType('Requirement', false)).toBe(
        'RequirementDefinition',
      )
    })

    it('returns RequirementUsage for Requirement usage', () => {
      expect(UsageService.getSysmlType('Requirement', true)).toBe(
        'RequirementUsage',
      )
    })

    it('returns ActionDefinition for TestPlan definition', () => {
      expect(UsageService.getSysmlType('TestPlan', false)).toBe(
        'ActionDefinition',
      )
    })

    it('returns ActionUsage for TestCase usage', () => {
      expect(UsageService.getSysmlType('TestCase', true)).toBe('ActionUsage')
    })
  })

  describe('getInheritanceConfig', () => {
    it('returns Requirement inheritance config with mixed modes', () => {
      const config = UsageService.getInheritanceConfig('Requirement')

      expect(config.itemType).toBe('Requirement')

      // Check inherit fields
      const inheritFields = config.fields.filter((f) => f.mode === 'inherit')
      expect(inheritFields.map((f) => f.fieldName)).toContain('description')
      expect(inheritFields.map((f) => f.fieldName)).toContain('type')
      expect(inheritFields.map((f) => f.fieldName)).toContain(
        'acceptanceCriteria',
      )

      // Check copy fields
      const copyFields = config.fields.filter((f) => f.mode === 'copy')
      expect(copyFields.map((f) => f.fieldName)).toContain('priority')

      // Check usage-only fields
      const usageOnlyFields = config.fields.filter(
        (f) => f.mode === 'usage-only',
      )
      expect(usageOnlyFields.map((f) => f.fieldName)).toContain(
        'verificationStatus',
      )
    })
  })

  describe('createUsage', () => {
    it('starts a usage-only field empty even when the definition has a value', async () => {
      // Requirement is the type with usage-only fields: verification status
      // belongs to the usage, not to the definition it was created from.
      const definition = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            masterId: randomUUID(),
            itemNumber: `R-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            revision: 'A',
            itemType: 'Requirement',
            name: 'Test Definition Requirement',
            state: 'Draft',
            designId,
            sysmlType: 'RequirementDefinition',
            metamodel: 'cascadia',
            isCurrent: true,
            createdBy: user.id,
            modifiedBy: user.id,
          })
          .returning(),
      )
      await testDb.db.insert(requirements).values({
        itemId: definition.id,
        description: 'Shall survive a 1 m drop',
        type: 'Functional',
        priority: 'High',
        verificationMethod: 'Test',
        verificationStatus: 'Passed',
      })

      const { usage } = await UsageService.createUsage(
        { definitionId: definition.id, targetDesignId: designId },
        user.id,
      )

      const usageRow = takeFirst(
        await testDb.db
          .select()
          .from(requirements)
          .where(eq(requirements.itemId, usage.id)),
      )
      expect(usageRow.verificationStatus).toBeNull()
      // ...while the rest of the row still carries over.
      expect(usageRow.description).toBe('Shall survive a 1 m drop')
      expect(usageRow.verificationMethod).toBe('Test')
      expect(usageRow.priority).toBe('High')
    })
  })
})
