// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Requirement import — a hierarchy in one sheet, and the round trip.
 *
 * Data-integrity gate: a child created before its parent, or linked to the
 * wrong one, is a hierarchy that silently disagrees with the sheet it came
 * from. Invariants pinned here:
 *
 *   - rows import in any order; every child's `parentRequirementId` names the
 *     row its sheet named, matched by number case-insensitively
 *   - a parent the design already holds is linked; one nobody holds fails the
 *     child alone, by number, and the rest of the sheet still imports
 *   - on a branch a parent is one that branch sees: its own additions and
 *     main's requirements, never another branch's draft or one it deleted
 *   - a loop and a self-parent are refused by row, and the rest still imports
 *   - a design's export imports into another design and exports identically
 *
 * The import runs on the jobs worker (`POST /api/v1/import/requirements`
 * only authorizes and queues it), so these call `ImportService` the way the
 * worker's handler does; the export is still the design route.
 *
 * Run: npx vitest run cascadia-requirements/src/import/ImportService.requirements.test.ts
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
import { eq, inArray } from 'drizzle-orm'
import {
  applyMappings,
  autoDetectMappings,
  getImportConfig,
  parseFile,
  validateRows,
} from '@cascadia/commons/import'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import { importRequirements as runRequirementImport } from '@/import/RequirementImportService'
import { validateRequirementHierarchy } from '@/import/requirement-hierarchy'
import { importRequirementsRequestSchema } from '@/import/types/requirement'
import designRoutes from '@/server/routes/design-requirements'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { ItemService } from '@/items/services/ItemService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { ValidationError } from '@/errors'
import { items, programMembers, programs } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'
import '@/items/registerItemTypes.server'

describe('requirement import', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/designs', designRoutes)
  let cookie: string
  let userId: string
  let programId: string
  let designId: string
  let unique: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const user = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    userId = user.id
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Import Program',
          code: `IMPR-${unique}`,
          createdBy: user.id,
        })
        .returning(),
    )
    programId = program.id
    await testDb.db.insert(programMembers).values({
      programId: program.id,
      userId: user.id,
      role: 'engineer',
    })
    designId = await createDesign('A')
    cookie = `session=${(await SessionManager.createSession(user.id)).sessionToken}`
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function createDesign(suffix: string): Promise<string> {
    const design = await DesignService.create(
      {
        programId,
        name: `Import Design ${suffix}`,
        code: `IMPRD-${unique}-${suffix}`,
        designType: 'Engineering',
      },
      userId,
    )
    return design.id
  }

  /** The request exactly as the route would have parsed it, defaults applied. */
  function importRequirements(body: Record<string, unknown>) {
    return runRequirementImport(
      importRequirementsRequestSchema.parse({ designId, ...body }),
      userId,
    )
  }

  const req = (
    itemNumber: string,
    name: string,
    parentItemNumber?: string,
    extra: Record<string, unknown> = {},
  ) => ({ itemNumber, name, parentItemNumber, ...extra })

  async function parentsOf(
    createdItems: Array<{ itemId: string; itemNumber: string }>,
  ): Promise<Map<string, string | null>> {
    const rows = await testDb.db
      .select({
        itemId: requirements.itemId,
        parentRequirementId: requirements.parentRequirementId,
      })
      .from(requirements)
      .where(
        inArray(
          requirements.itemId,
          createdItems.map((item) => item.itemId),
        ),
      )
    const numberById = new Map<string, string>()
    for (const item of createdItems)
      numberById.set(item.itemId, item.itemNumber)
    const parentById = new Map<string, string | null>()
    for (const row of rows) parentById.set(row.itemId, row.parentRequirementId)
    const parents = new Map<string, string | null>()
    for (const item of createdItems) {
      const parentId = parentById.get(item.itemId) ?? null
      parents.set(
        item.itemNumber,
        parentId ? (numberById.get(parentId) ?? parentId) : null,
      )
    }
    return parents
  }

  it('is the sheet import the wizard finds for Requirement, beside the core ones', () => {
    // The registry the import wizard reads on every step. Core's entries
    // answer as before, and the module's carries what core no longer knows:
    // the row schema, the hierarchy check and the request body.
    expect(getImportConfig('Part').apiEndpoint).toBe('/api/v1/import/parts')
    const config = getImportConfig('Requirement')
    expect(config.apiEndpoint).toBe('/api/v1/import/requirements')
    expect(config.rowSchema).toBeDefined()
    expect(config.validateSheet).toBeTypeOf('function')
    expect(config.buildRequest).toBeTypeOf('function')
  })

  it('imports a hierarchy in any row order, parents by item number', async () => {
    const result = await importRequirements({
      rows: [
        req('REQ-1-D1', 'Child', 'REQ-1'),
        req('REQ-1', 'Parent'),
        req('REQ-1-D1-D1', 'Grandchild', 'req-1-d1 '),
        req('REQ-2', 'Another root'),
      ],
    })
    expect(result.successCount).toBe(4)
    expect(result.errorCount).toBe(0)
    expect(result.parentsLinked).toBe(2)

    const parents = await parentsOf(result.createdItems)
    expect(parents.get('REQ-1')).toBeNull()
    expect(parents.get('REQ-1-D1')).toBe('REQ-1')
    expect(parents.get('REQ-1-D1-D1')).toBe('REQ-1-D1')
    expect(parents.get('REQ-2')).toBeNull()
  })

  it('links a child to a parent the design already holds, and names one nobody holds', async () => {
    const existing = await ItemService.create<PersistedItem>(
      'Requirement',
      {
        itemNumber: `REQ-EXISTING-${unique}`,
        revision: '-',
        name: 'Already here',
        designId,
      } as PersistedItem,
      userId,
    )

    const result = await importRequirements({
      rows: [
        req('REQ-E-D1', 'Child of the existing one', existing.itemNumber),
        req('REQ-N-D1', 'Orphan', 'REQ-NOBODY'),
        req('REQ-3', 'Root'),
      ],
    })
    expect(result.successCount).toBe(2)
    expect(result.parentsLinked).toBe(1)
    expect(result.failedRows).toEqual([
      { rowNumber: 3, errors: ['Parent requirement not found: REQ-NOBODY'] },
    ])

    const [child] = await testDb.db
      .select({ parentRequirementId: requirements.parentRequirementId })
      .from(requirements)
      .innerJoin(items, eq(items.id, requirements.itemId))
      .where(eq(items.itemNumber, 'REQ-E-D1'))
    expect(child?.parentRequirementId).toBe(existing.id)
  })

  it('refuses a branch of another design and writes nothing', async () => {
    const otherDesignId = await createDesign('B')
    const branch = await BranchService.createWorkspaceBranch(
      otherDesignId,
      userId,
      'elsewhere',
    )

    await expect(
      importRequirements({
        branchId: branch.id,
        rows: [req(`REQ-W-${unique}`, 'Written nowhere')],
      }),
    ).rejects.toThrow(ValidationError)

    expect(
      await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(inArray(items.designId, [designId, otherDesignId])),
    ).toEqual([])
  })

  describe('on a branch', () => {
    /** A branch of the design that holds one requirement of its own. */
    async function branchHolding(name: string, itemNumber: string) {
      const branch = await BranchService.createWorkspaceBranch(
        designId,
        userId,
        name,
      )
      const drafted = await importRequirements({
        branchId: branch.id,
        rows: [req(itemNumber, 'Drafted here')],
      })
      expect(drafted.successCount).toBe(1)
      return { branchId: branch.id, itemId: drafted.createdItems[0]!.itemId }
    }

    async function existingRequirement(itemNumber: string) {
      return ItemService.create<PersistedItem>(
        'Requirement',
        {
          itemType: 'Requirement',
          itemNumber,
          name: 'On main',
          revision: '-',
          designId,
        } as PersistedItem,
        userId,
      )
    }

    it('links a child to a parent the branch or main holds', async () => {
      const onMain = await existingRequirement('REQ-MAIN')
      const { branchId, itemId } = await branchHolding('own', 'REQ-OWN')

      const result = await importRequirements({
        branchId,
        rows: [
          req('REQ-A', 'Under the draft', 'REQ-OWN'),
          req('REQ-B', 'Under main', 'REQ-MAIN'),
        ],
      })

      expect(result.failedRows).toEqual([])
      const parents = await parentsOf(result.createdItems)
      expect(parents.get('REQ-A')).toBe(itemId)
      expect(parents.get('REQ-B')).toBe(onMain.id)
    })

    it('does not find a parent only another branch holds', async () => {
      await branchHolding('theirs', 'REQ-THEIRS')
      const { branchId } = await branchHolding('own', 'REQ-OWN')

      const result = await importRequirements({
        branchId,
        rows: [
          req('REQ-A', 'Under a foreign draft', 'REQ-THEIRS'),
          req('REQ-B', 'Under the draft', 'REQ-OWN'),
        ],
      })

      expect(result.failedRows.map((row) => row.rowNumber)).toEqual([2])
      expect(result.createdItems.map((item) => item.itemNumber)).toEqual([
        'REQ-B',
      ])
    })

    it('does not find a parent the branch has deleted', async () => {
      const onMain = await existingRequirement('REQ-MAIN')
      const { branchId } = await branchHolding('own', 'REQ-OWN')
      await CheckoutService.deleteOnBranch(
        onMain.masterId,
        branchId,
        'Removed',
        userId,
      )

      const result = await importRequirements({
        branchId,
        rows: [req('REQ-A', 'Under a deleted one', 'REQ-MAIN')],
      })

      expect(result.successCount).toBe(0)
      expect(result.failedRows.map((row) => row.rowNumber)).toEqual([2])
    })
  })

  it('refuses a requirement that is there already and hangs its children under that one', async () => {
    const sheet = [
      req('REQ-TOP', 'Top'),
      req('REQ-TOP-D1', 'Derived', 'REQ-TOP'),
    ]
    const seeded = await importRequirements({ rows: sheet })
    expect(seeded.successCount).toBe(2)
    // Under change control the number stands at a formal revision
    await testDb.db
      .update(items)
      .set({ state: 'Released', revision: 'A' })
      .where(eq(items.designId, designId))
    const branch = await BranchService.createWorkspaceBranch(
      designId,
      userId,
      'again',
    )

    const again = await importRequirements({
      branchId: branch.id,
      rows: [...sheet, req('REQ-TOP-D2', 'New', 'req-top')],
    })

    expect(again.failedRows.map((row) => row.rowNumber)).toEqual([2, 3])
    expect(again.failedRows[0]!.errors[0]).toContain("'REQ-TOP' already exists")
    expect(again.createdItems.map((item) => item.itemNumber)).toEqual([
      'REQ-TOP-D2',
    ])
    expect((await parentsOf(again.createdItems)).get('REQ-TOP-D2')).toBe(
      seeded.createdItems.find((item) => item.itemNumber === 'REQ-TOP')!.itemId,
    )
    const held = await testDb.db
      .select({ itemNumber: items.itemNumber })
      .from(items)
      .where(eq(items.designId, designId))
    expect(held.map((row) => row.itemNumber).sort()).toEqual([
      'REQ-TOP',
      'REQ-TOP-D1',
      'REQ-TOP-D2',
    ])
  })

  it('refuses a loop and a self-parent by row, and imports the rest', async () => {
    const result = await importRequirements({
      rows: [
        req('REQ-A', 'a', 'REQ-B'),
        req('REQ-B', 'b', 'REQ-A'),
        req('REQ-C', 'c', 'REQ-C'),
        req('REQ-C-D1', 'under c', 'REQ-C'),
        req('REQ-D', 'd'),
      ],
    })
    expect(result.successCount).toBe(1)
    expect(result.createdItems[0]?.itemNumber).toBe('REQ-D')
    expect(result.failedRows.map((row) => row.rowNumber)).toEqual([2, 3, 4, 5])
    expect(result.failedRows[0]?.errors[0]).toContain('loops back')
    expect(result.failedRows[2]?.errors[0]).toBe(
      'A requirement cannot be its own parent',
    )
    expect(result.failedRows[3]?.errors[0]).toBe(
      'Parent requirement on row 4 cannot be imported',
    )
  })

  it("round-trips a design's requirements through the exported sheet", async () => {
    const seeded = await importRequirements({
      rows: [
        req('REQ-10', 'Rated payload, 250 kg', undefined, {
          description: 'The cart shall carry 250 kg, "rated"',
          type: 'Performance',
          priority: 'MustHave',
          category: 'Performance',
          source: 'Product brief',
          acceptanceCriteria: 'Carries 250 kg with <= 5 mm deflection',
          verificationMethod: 'Test',
        }),
        req('REQ-10-D1', 'Deck deflection', 'REQ-10', {
          type: 'Performance',
          priority: 'ShouldHave',
          verificationMethod: 'Analysis',
        }),
        req('REQ-11', 'E-stop', undefined, { priority: 'MustHave' }),
      ],
    })
    expect(seeded.errorCount).toBe(0)

    const exported = await app.request(
      `/api/v1/designs/${designId}/requirements-export`,
      { headers: { Cookie: cookie } },
    )
    expect(exported.status).toBe(200)
    expect(exported.headers.get('Content-Type')).toContain('text/csv')
    const csv = await exported.text()
    expect(csv.split('\n')[0]).toBe(
      'Requirement Number,Title,Description,Type,Priority,Category,Source,Acceptance Criteria,Verification Method,Parent Requirement',
    )

    // The sheet back in, the way the wizard reads it: parsed, auto-mapped,
    // validated, the hierarchy checked — nothing to fix by hand.
    const parsed = await parseFile(
      new File([csv], 'requirements.csv', { type: 'text/csv' }),
    )
    const mappings = autoDetectMappings(parsed.headers, 'Requirement')
    expect(
      mappings.map((m) => m.targetField).filter((f) => f !== null),
    ).toHaveLength(10)
    const validated = validateRequirementHierarchy(
      validateRows(
        applyMappings(parsed.rows, mappings, {
          collectUnmappedAsAttributes: true,
        }),
        parsed.rows,
        'Requirement',
      ),
    )
    expect(validated.every((row) => row.isValid)).toBe(true)

    const targetDesignId = await createDesign('B')
    const imported = await runRequirementImport(
      importRequirementsRequestSchema.parse({
        designId: targetDesignId,
        rows: validated.map((row) => ({
          ...row.mappedData,
          revision: '-',
        })),
      }),
      userId,
    )
    expect(imported.errorCount).toBe(0)
    expect(imported.successCount).toBe(3)
    expect(imported.parentsLinked).toBe(1)

    const exportedAgain = await app.request(
      `/api/v1/designs/${targetDesignId}/requirements-export`,
      { headers: { Cookie: cookie } },
    )
    expect(await exportedAgain.text()).toBe(csv)
  })
})
