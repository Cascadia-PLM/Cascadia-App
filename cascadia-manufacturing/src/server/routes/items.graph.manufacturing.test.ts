// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Items graph endpoint — derived-edge extension tests
 *
 * Complex-algorithm gate: the graph walk stitches stored relationships
 * with edges derived from columns (physical_parts.partMasterId,
 * work_orders.partId, vault_files.itemId) under direction, depth, and
 * type filters. Fixture for the physical domain is the canonical
 * traceability chain:
 *
 *   component units C-1, C-2 produced by WO-comp
 *     └─ C-1 consumed by WO-asm → produces assembly unit A-1
 *
 * Invariants: from a part the graph reaches its work orders and physical
 * instances through top-down BUILDS/INSTANCE_OF edges; upstream expansion
 * of a work order reaches the part it builds; direction filters gate the
 * derived edges the same way they gate stored ones.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/items.graph.manufacturing.test.ts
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
import { Hono } from 'hono'
import type { TestUser } from '@/__tests__/fixtures/users'
import itemsRoutes from '@/server/routes/items'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { WorkOrderService } from '@/services/WorkOrderService'
import { WorkOrderMaterialService } from '@/services/WorkOrderMaterialService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'

// Import to register item types
import '@/items/registerItemTypes.server'

interface GraphNode {
  id: string
  type: string
  data: {
    itemType?: string
    itemNumber?: string
    // fileNode payload
    fileName?: string
    fileCategory?: string | null
    isPrimaryModel?: boolean
    fileVersion?: number
    level?: number
  }
}
interface GraphEdge {
  id: string
  source: string
  target: string
  label?: string
  data: {
    relationshipType: string
    isPhysicalRelationship?: boolean
    isFileRelationship?: boolean
  }
}

describe('GET /api/items/:id/graph — manufacturing’s derived edges', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/items', itemsRoutes)
  let user: TestUser
  let designId: string
  let cookie: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()

    // The graph route now gates on the center item's type permission and on
    // design access, so this fixture needs a role and real program membership.
    // ProgramService.create enrols its creator; a direct insert into
    // `programs` does not, which is why the row is no longer built by hand.
    user = (await insertTestUserWithRole(testDb.db, 'User')).user
    permissionService.clearCache()
    const program = await ProgramService.create(
      {
        name: 'Test Program',
        code: `PROG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      },
      user.id,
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

    const { sessionToken } = await SessionManager.createSession(user.id)
    cookie = `session=${sessionToken}`
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function createPart(name: string, trackingMode: 'none' | 'serial') {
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

  /** Component units built by WO-comp; C-1 consumed into assembly A-1. */
  async function buildChain() {
    const component = await createPart('Component', 'serial')
    const assembly = await createPart('Assembly', 'serial')

    const woComp = await WorkOrderService.create(
      { partId: component.id, quantity: 2, assignedTo: [] } as any,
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

    return {
      component,
      assembly,
      woComp,
      woAsm,
      c1: producedComponents.find((u) => u.serialNumber === 'C-1')!,
      assemblyUnit: producedAssemblies[0]!,
    }
  }

  async function fetchGraph(itemId: string, params = 'depth=3') {
    const response = await app.request(
      `/api/v1/items/${itemId}/graph?${params}`,
      { headers: { cookie } },
    )
    expect(response.status).toBe(200)
    return (await response.json()) as {
      nodes: Array<GraphNode>
      edges: Array<GraphEdge>
    }
  }

  const findEdge = (
    edges: Array<GraphEdge>,
    source: string,
    target: string,
    type: string,
  ) =>
    edges.find(
      (e) =>
        e.source === source &&
        e.target === target &&
        e.data.relationshipType === type,
    )

  it('reaches work orders and physical instances from a part via top-down derived edges', async () => {
    const chain = await buildChain()

    const graph = await fetchGraph(chain.assembly.id!)
    const nodeIds = graph.nodes.map((n) => n.id)

    // Physical web is present: the building WO, the produced unit, and —
    // one hop further through C-1 — the component chain.
    expect(nodeIds).toContain(chain.woAsm.id)
    expect(nodeIds).toContain(chain.assemblyUnit.unitItemId)
    expect(nodeIds).toContain(chain.c1.unitItemId)

    // Derived edges point top-down (part above) and are flagged.
    const builds = findEdge(
      graph.edges,
      chain.assembly.id!,
      chain.woAsm.id,
      'BUILDS',
    )
    expect(builds).toBeDefined()
    expect(builds!.label).toBe('built by')
    expect(builds!.data.isPhysicalRelationship).toBe(true)

    const instance = findEdge(
      graph.edges,
      chain.assembly.id!,
      chain.assemblyUnit.unitItemId,
      'INSTANCE_OF',
    )
    expect(instance).toBeDefined()
    expect(instance!.label).toBe('instance')

    // Stored physical edges keep their WO-as-source direction.
    expect(
      findEdge(
        graph.edges,
        chain.woAsm.id,
        chain.assemblyUnit.unitItemId,
        'Produces',
      ),
    ).toBeDefined()
    expect(
      findEdge(graph.edges, chain.woAsm.id, chain.c1.unitItemId, 'Consumes'),
    ).toBeDefined()
  })

  it('links a physical unit back to its part lineage when walked from the physical side', async () => {
    const chain = await buildChain()

    const graph = await fetchGraph(chain.c1.unitItemId, 'depth=2')
    const nodeIds = graph.nodes.map((n) => n.id)

    expect(nodeIds).toContain(chain.component.id)
    expect(
      findEdge(
        graph.edges,
        chain.component.id!,
        chain.c1.unitItemId,
        'INSTANCE_OF',
      ),
    ).toBeDefined()
  })

  it('gates derived edges by direction like stored ones', async () => {
    const chain = await buildChain()

    // Downstream (outgoing) from the part reveals its physical web.
    const outgoing = await fetchGraph(
      chain.assembly.id!,
      'depth=1&direction=outgoing',
    )
    expect(outgoing.nodes.map((n) => n.id)).toContain(chain.woAsm.id)
    expect(outgoing.nodes.map((n) => n.id)).toContain(
      chain.assemblyUnit.unitItemId,
    )

    // Upstream (incoming) from the part must not.
    const incoming = await fetchGraph(
      chain.assembly.id!,
      'depth=1&direction=incoming',
    )
    expect(
      incoming.edges.some(
        (e) =>
          e.data.relationshipType === 'BUILDS' ||
          e.data.relationshipType === 'INSTANCE_OF',
      ),
    ).toBe(false)

    // Upstream from the work order reaches the part it builds, without
    // dragging in its consumed/produced material (outgoing edges).
    const woUpstream = await fetchGraph(
      chain.woAsm.id,
      'depth=1&direction=incoming',
    )
    expect(woUpstream.nodes.map((n) => n.id)).toContain(chain.assembly.id)
    expect(
      findEdge(woUpstream.edges, chain.assembly.id!, chain.woAsm.id, 'BUILDS'),
    ).toBeDefined()
    expect(
      woUpstream.edges.some((e) => e.data.relationshipType === 'Produces'),
    ).toBe(false)
  })

  it('honors the relationship type filter for derived edges', async () => {
    const chain = await buildChain()

    const graph = await fetchGraph(
      chain.assembly.id!,
      'depth=1&types=INSTANCE_OF',
    )
    expect(
      graph.edges.every((e) => e.data.relationshipType === 'INSTANCE_OF'),
    ).toBe(true)
    expect(graph.nodes.map((n) => n.id)).toContain(
      chain.assemblyUnit.unitItemId,
    )
    expect(graph.nodes.map((n) => n.id)).not.toContain(chain.woAsm.id)
  })
})
