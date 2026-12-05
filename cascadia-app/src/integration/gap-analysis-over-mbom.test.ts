// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Gap analysis over a manufacturing BOM
 *
 * Complex-algorithm gate, and one that exists only where two modules meet:
 * Requirements' gap analysis asks for a design's EBOM→MBOM mapping through a
 * registry, and Manufacturing's `MbomService` is what answers. Neither package
 * imports the other; `registerModuleData()` joins them, and this suite runs
 * with that join made. Requirements' own suite covers the analysis with no
 * mapping registered.
 *
 * Run: npx vitest run cascadia-app/src/integration/gap-analysis-over-mbom.test.ts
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
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemService } from '@/items/services/ItemService'
import { GapAnalysisService } from '@/services/GapAnalysisService'
import { MbomService } from '@/services/MbomService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { permissionService } from '@/auth/permission-service'
import { itemRelationships } from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

type Created = { id: string; masterId: string; itemNumber: string }

describe('gap analysis over an MBOM', () => {
  const testDb = new TestDatabase()

  let user: TestUser
  let programId: string
  let designId: string
  let unique: string

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()

    unique = `GA${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    user = (await insertTestUserWithRole(testDb.db, 'User')).user
    permissionService.clearCache()

    const program = await ProgramService.create(
      { name: 'Gap Program', code: `GAP-${unique}` },
      user.id,
    )
    programId = program.id

    const design = await DesignService.create(
      {
        programId,
        name: 'Gap Design',
        code: `GAD-${unique}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function create(type: string, suffix: string, extra = {}) {
    return (await ItemService.create(
      type,
      {
        itemNumber: `${type.slice(0, 3).toUpperCase()}-${unique}-${suffix}`,
        revision: 'A',
        name: `${type} ${suffix}`,
        designId,
        ...extra,
      } as never,
      user.id,
    )) as Created
  }

  /** A traceability edge, which is a plain row — none of these is a BOM line. */
  async function link(sourceId: string, targetId: string, type: string) {
    await testDb.db.insert(itemRelationships).values({
      sourceId,
      targetId,
      relationshipType: type,
      createdBy: user.id,
      modifiedBy: user.id,
    })
  }

  // ==========================================================================
  // Engineering
  // ==========================================================================

  // ==========================================================================
  // Manufacturing — the EBOM/MBOM mapping
  // ==========================================================================

  it('finds no orphans in an MBOM whose every item was linked on derivation', async () => {
    // Derivation copies the root Part's reachable subtree, so both parts hang
    // off one root.
    const p1 = await create('Part', 'P1')
    const p2 = await create('Part', 'P2')
    await link(p1.id, p2.id, 'BOM')

    const mbom = await MbomService.createFromEbom(
      {
        sourceDesignId: designId,
        name: 'Derived MBOM',
        code: `GAM-${unique}`,
        copyBomStructure: true,
        linkToSource: true,
        renumberItems: true,
      },
      user.id,
    )

    const mbomResult = await GapAnalysisService.analyze({
      designId: mbom.design.id,
    })

    expect(
      mbomResult.gaps.filter((g) => g.type === 'orphan_mbom_item'),
    ).toHaveLength(0)
    expect(mbomResult.coverage.manufacturing).toMatchObject({
      total: 2,
      linkedToEbom: 2,
    })
  })

  it('reports an MBOM part that nothing derived as an orphan', async () => {
    await create('Part', 'P1')
    const mbom = await MbomService.createFromEbom(
      {
        sourceDesignId: designId,
        name: 'Derived MBOM',
        code: `GAM-${unique}`,
        copyBomStructure: true,
        linkToSource: true,
        renumberItems: true,
      },
      user.id,
    )

    // A part added to the MBOM by hand — manufacturing-only, no EBOM twin.
    const handAdded = (await ItemService.create(
      'Part',
      {
        itemNumber: `PRT-${unique}-MFGONLY`,
        revision: 'A',
        name: 'Manufacturing-only fixture',
        designId: mbom.design.id,
      } as never,
      user.id,
    )) as Created

    const mbomResult = await GapAnalysisService.analyze({
      designId: mbom.design.id,
    })

    expect(
      mbomResult.gaps
        .filter((g) => g.type === 'orphan_mbom_item')
        .map((g) => g.itemNumber),
    ).toEqual([handAdded.itemNumber])
  })
})
