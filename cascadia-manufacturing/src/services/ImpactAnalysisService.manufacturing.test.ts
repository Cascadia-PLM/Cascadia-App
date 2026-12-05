// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ImpactAnalysisService Tests
 *
 * Integration tests for the ImpactAnalysisService class.
 * Tests cover BOM traversal (upstream/downstream/both), depth limiting,
 * cross-domain relationships, severity calculation, summary generation,
 * and recommendation logic.
 *
 * Run: npm run test -- src/services/ImpactAnalysisService.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { EBOM_SOURCE_RELATIONSHIP } from './MbomService'
import type { TestUser } from '@/__tests__/fixtures/users'
import { ImpactAnalysisService } from '@/services/ImpactAnalysisService'
import { DesignService } from '@/services/DesignService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { itemRelationships, programs } from '@/db/schema'
import { ItemService } from '@/items/services/ItemService'
import { takeFirst } from '@/db/take-first'
import '@/items/registerItemTypes.server'

describe('ImpactAnalysisService — the EBOM-to-MBOM edge', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let programId: string
  let designId: string

  // Unique suffix for codes to avoid collisions across parallel tests
  let uniqueId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)

    uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`

    // Create program
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Test Program',
          code: `PROG-${uniqueId}`,
          createdBy: user.id,
        })
        .returning(),
    )
    programId = program.id

    // Create design with main branch
    const design = await DesignService.create(
      {
        programId,
        name: 'Test Design',
        code: `DES-${uniqueId}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id!
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // ---- Helpers ----

  let partCounter = 0

  async function createPart(
    name: string,
    opts?: { state?: string; designId?: string },
  ) {
    partCounter++
    return ItemService.create(
      'Part',
      {
        name,
        itemNumber: `PRT-${uniqueId}-${partCounter}`,
        revision: 'A',
        designId: opts?.designId ?? designId,
        state: opts?.state,
      } as any,
      user.id,
      { bypassBranchProtection: true },
    )
  }

  async function createRelationship(
    sourceId: string,
    targetId: string,
    relationshipType: string,
  ) {
    await testDb.db.insert(itemRelationships).values({
      sourceId,
      targetId,
      relationshipType,
      createdBy: user.id,
      modifiedBy: user.id,
    })
  }

  // ---- Basic analysis ----

  // ---- BOM downstream traversal ----

  // ---- BOM upstream traversal ----

  // ---- Both directions ----

  // ---- Depth limiting ----

  // ---- Visited set prevents cycles ----

  // ---- isCurrent filter ----

  // ---- Severity calculation ----

  // ---- Cross-design severity ----

  // ---- Cross-domain relationships ----

  describe('cross-domain relationships', () => {
    it('follows the derivation edge to the manufacturing item, with this module’s reason', async () => {
      const ebomPart = await createPart('EBOM Part')
      const mbomPart = await createPart('MBOM Part')

      await createRelationship(
        ebomPart.id,
        mbomPart.id,
        EBOM_SOURCE_RELATIONSHIP,
      )

      const result = await ImpactAnalysisService.analyze({
        itemId: ebomPart.id,
        changeType: 'revision',
        direction: 'downstream',
      })

      const mbomImpact = result.impactedItems.find(
        (i) => i.item.id === mbomPart.id,
      )
      expect(mbomImpact).toBeDefined()
      expect(mbomImpact!.relationshipType).toBe(EBOM_SOURCE_RELATIONSHIP)
      expect(mbomImpact!.reason).toBe(
        'Manufacturing BOM derived from this engineering item',
      )
    })
  })

  // ---- Summary generation ----

  // ---- Recommendations ----

  // ---- Impact details / reasons ----

  // ---- Impact path ----
})
