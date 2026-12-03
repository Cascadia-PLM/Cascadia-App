// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ImpactAnalysisService — with this module's impact rules registered: a
 * change reaches the requirements an item satisfies, in the requirements
 * domain, with the reason and action the rule supplies. Split from core's
 * `ImpactAnalysisService.test.ts`, which covers the walk itself.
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
import { eq } from 'drizzle-orm'
import type { TestUser } from '@/__tests__/fixtures/users'
import { DesignService } from '@/services/DesignService'
import { ImpactAnalysisService } from '@/services/ImpactAnalysisService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { itemRelationships, items, programs } from '@/db/schema'
import { ItemService } from '@/items/services/ItemService'
import { takeFirst } from '@/db/take-first'
import '@/items/registerItemTypes.server'

describe('ImpactAnalysisService with Requirements impact rules', () => {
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

  async function createRequirement(name: string) {
    partCounter++
    return ItemService.create(
      'Requirement',
      {
        name,
        itemNumber: `REQ-${uniqueId}-${partCounter}`,
        revision: 'A',
        designId,
        type: 'Functional',
        priority: 'MustHave',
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

  describe('revision lineage', () => {
    /**
     * A release superseded `item`: the new row is the master's current one
     * and the old row is not, and nothing re-points the edges that name it —
     * the shape every revision leaves behind.
     */
    async function revise(item: {
      id: string
      masterId: string
      itemNumber: string
      itemType: string
      name: string | null
      state: string
    }) {
      await testDb.db
        .update(items)
        .set({ isCurrent: false })
        .where(eq(items.id, item.id))
      return takeFirst(
        await testDb.db
          .insert(items)
          .values({
            masterId: item.masterId,
            designId,
            itemNumber: item.itemNumber,
            revision: 'B',
            itemType: item.itemType,
            name: item.name,
            state: item.state,
            isCurrent: true,
            createdBy: user.id,
            modifiedBy: user.id,
          })
          .returning(),
      )
    }

    it('reads a claim made against the revision a requirement superseded, and reports the current row', async () => {
      const part = await createPart('Satisfier')
      const requirement = await createRequirement('Revised')
      await createRelationship(part.id, requirement.id, 'SATISFIES')
      const revised = await revise(requirement)

      // Downstream from the part: the claim names rev A, and rev B stands
      // for it now.
      const fromPart = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'revision',
        direction: 'downstream',
      })
      expect(fromPart.impactedItems.map((i) => i.item.id)).toEqual([revised.id])

      // Upstream from rev B: it inherited the claim rev A received.
      const fromRequirement = await ImpactAnalysisService.analyze({
        itemId: revised.id,
        changeType: 'revision',
        direction: 'upstream',
      })
      expect(fromRequirement.impactedItems.map((i) => i.item.id)).toEqual([
        part.id,
      ])
    })

    it('does not report the claim a revision of the source left behind', async () => {
      const part = await createPart('Old claimant')
      const requirement = await createRequirement('Target')
      await createRelationship(part.id, requirement.id, 'SATISFIES')
      // Rev B carries no claim: the change order that revised the part
      // dropped it on purpose, and the old row's claim is not followed.
      await revise(part)

      const result = await ImpactAnalysisService.analyze({
        itemId: requirement.id,
        changeType: 'revision',
        direction: 'upstream',
      })
      expect(result.impactedItems).toHaveLength(0)
    })
  })

  describe('cross-domain relationships', () => {
    it('finds items connected by SATISFIES relationship', async () => {
      const part = await createPart('Test Part')
      const req = await createRequirement('Test Requirement')

      // Part SATISFIES Requirement
      await createRelationship(part.id, req.id, 'SATISFIES')

      const result = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'specification_change',
        direction: 'downstream',
      })

      // The cross-domain traversal should find the requirement
      const reqImpact = result.impactedItems.find((i) => i.item.id === req.id)
      expect(reqImpact).toBeDefined()
      expect(reqImpact!.relationshipType).toBe('SATISFIES')
      expect(reqImpact!.domain).toBe('requirements')
    })

    it('respects direction filter for cross-domain relationships', async () => {
      const part = await createPart('Part')
      const req = await createRequirement('Req')

      // Part SATISFIES Requirement (source=Part, target=Requirement)
      await createRelationship(part.id, req.id, 'SATISFIES')

      // Upstream from the Part should find the Requirement (as target->source)
      // Actually, cross-domain upstream means !isSource (the item is the target)
      // Part is the source in SATISFIES, so analyzing Part upstream should NOT find Req
      // But analyzing Req upstream SHOULD find Part
      const resultUpstream = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'revision',
        direction: 'upstream',
      })

      // Part is the source in the relationship. upstream = !isSource.
      // Since Part is always the source here, upstream from Part sees no cross-domain.
      const reqInUpstream = resultUpstream.impactedItems.find(
        (i) => i.item.id === req.id,
      )
      expect(reqInUpstream).toBeUndefined()

      // Downstream from Part should find Req
      const resultDownstream = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'revision',
        direction: 'downstream',
      })

      const reqInDownstream = resultDownstream.impactedItems.find(
        (i) => i.item.id === req.id,
      )
      expect(reqInDownstream).toBeDefined()
    })
  })

  describe('summary generation', () => {
    it('breaks down counts by domain', async () => {
      const part = await createPart('Test Part')
      const req = await createRequirement('Test Req')

      await createRelationship(part.id, req.id, 'SATISFIES')

      const result = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'revision',
        direction: 'both',
      })

      // Requirement domain should be counted
      expect(result.summary.byDomain.requirements).toBeGreaterThanOrEqual(1)
    })
  })

  describe('recommendations', () => {
    it('recommends requirement re-verification when requirements are impacted', async () => {
      const part = await createPart('Test Part')
      const req = await createRequirement('Test Req')

      await createRelationship(part.id, req.id, 'SATISFIES')

      const result = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'revision',
        direction: 'both',
      })

      const reqRec = result.recommendations.find((r) =>
        r.includes('requirement'),
      )
      expect(reqRec).toBeDefined()
    })
  })

  describe('impact details', () => {
    it('generates SATISFIES-specific reason', async () => {
      const part = await createPart('Part')
      const req = await createRequirement('Req')

      await createRelationship(part.id, req.id, 'SATISFIES')

      const result = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'specification_change',
        direction: 'downstream',
      })

      const reqImpact = result.impactedItems.find((i) => i.item.id === req.id)
      expect(reqImpact).toBeDefined()
      expect(reqImpact!.reason).toContain('requirement')
      expect(reqImpact!.requiredAction).toContain('satisfaction')
    })
  })

  // ---- Domain filtering ----

  describe('includeDomains filtering', () => {
    it('filters out items not in included domains', async () => {
      const part = await createPart('Part')
      const req = await createRequirement('Req')

      await createRelationship(part.id, req.id, 'SATISFIES')

      // Only include engineering domain, exclude requirements
      const result = await ImpactAnalysisService.analyze({
        itemId: part.id,
        changeType: 'revision',
        direction: 'both',
        includeDomains: ['engineering'],
      })

      // Requirement should be filtered out since it's in 'requirements' domain
      const reqImpact = result.impactedItems.find((i) => i.item.id === req.id)
      expect(reqImpact).toBeUndefined()
    })
  })
})
