// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ThreadService physical domain — what this module adds to the walk: a
 * physical part's evidence pulls the requirement it evidences into the
 * thread. Split from core's `ThreadService.physical.test.ts`, whose canonical
 * chain fixture this repeats:
 *
 *   feedstock lot LOT-A
 *     consumed by WO-comp, which produces component units C-1, C-2
 *       C-1 consumed by WO-asm, which produces assembly unit A-1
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
import { EvidenceService } from '@/services/EvidenceService'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ThreadService } from '@/services/ThreadService'
import { WorkOrderService } from '@/services/WorkOrderService'
import { WorkOrderMaterialService } from '@/services/WorkOrderMaterialService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { programs } from '@/db/schema'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('ThreadService physical domain: requirement evidence', () => {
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

  async function createPart(
    name: string,
    trackingMode: 'none' | 'lot' | 'serial',
  ) {
    const part = await ItemService.create(
      'Part',
      {
        designId,
        revision: 'A',
        name,
        partType: 'Manufacture',
        trackingMode,
      } as any,
      user.id,
    )
    return part as { id?: string; masterId?: string }
  }

  /** Build the canonical two-level chain and return every actor. */
  async function buildChain() {
    const feedstock = await createPart('Feedstock', 'lot')
    const component = await createPart('Component', 'serial')
    const assembly = await createPart('Assembly', 'serial')

    const woComp = await WorkOrderService.create(
      { partId: component.id, quantity: 2, assignedTo: [] } as any,
      user.id,
    )
    await WorkOrderMaterialService.consume(
      woComp.id,
      { partMasterId: feedstock.masterId!, lotNumber: 'LOT-A', quantity: 4 },
      user.id,
    )
    const producedComponents = await WorkOrderMaterialService.produce(
      woComp.id,
      ['C-1', 'C-2'],
      user.id,
    )

    const woAsm = await WorkOrderService.create(
      { partId: assembly.id, quantity: 1, assignedTo: [] } as any,
      user.id,
    )
    await WorkOrderMaterialService.consume(
      woAsm.id,
      { partMasterId: component.masterId!, serialNumber: 'C-1' },
      user.id,
    )
    const producedAssemblies = await WorkOrderMaterialService.produce(
      woAsm.id,
      ['A-1'],
      user.id,
    )

    const lotLine = (await WorkOrderMaterialService.list(woComp.id))[0]!
    return {
      feedstock,
      component,
      assembly,
      woComp,
      woAsm,
      lotItemId: lotLine.targetItemId,
      c1: producedComponents.find((u) => u.serialNumber === 'C-1')!,
      c2: producedComponents.find((u) => u.serialNumber === 'C-2')!,
      assemblyUnit: producedAssemblies[0]!,
    }
  }

  it('evidence on a reached instance pulls its requirement into the thread', async () => {
    const chain = await buildChain()

    const requirement = (await ItemService.create(
      'Requirement',
      { designId, revision: 'A', name: 'Material certification' } as any,
      user.id,
    )) as { id?: string }
    await EvidenceService.addEvidence(
      chain.lotItemId,
      requirement.id!,
      user.id,
      'mill cert §1.2.3',
    )

    const thread = await ThreadService.getThread({
      itemId: chain.feedstock.id!,
    })

    expect(thread.domains.requirements.map((n) => n.id)).toContain(
      requirement.id,
    )
    const evidenceEdge = thread.relationships.find(
      (r) =>
        r.relationshipType === 'Evidences' && r.sourceId === chain.lotItemId,
    )
    expect(evidenceEdge?.targetId).toBe(requirement.id)
  })
})
