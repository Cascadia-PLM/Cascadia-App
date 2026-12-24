// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * MaterializationService Tests
 *
 * Data-integrity tests for materializing a design session into real PLM data.
 * The invariants under test:
 * - The executed behavior matches the plan shown in the preview
 *   (same mode, same target, same counts).
 * - Every created item lands in the 'Draft' state on the target design.
 * - For a released (branch-protected) design, an ECO is created and the new
 *   items land on its branch as 'added' working copies — main stays untouched.
 * - That ECO lists exactly those items as affected, each to be released: what
 *   reviewers see and what the merge releases are the same set.
 * - Every file the session staged for a node is attached exactly once to the
 *   item that node became, on that item's branch, resumed runs included.
 *
 * Run: npx vitest run src/design-engine/materialize.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { and, eq, inArray } from 'drizzle-orm'
import { MaterializationService } from './materialize'
import { DesignSessionService } from './session-service'
import { DesignSessionFileService } from './session-files'
import { instructionContentWriter } from './work-instructions/content-writer'
import type { MaterializationActor } from './materialize-access'
import type { DesignSession } from './session-service'
import type {
  BomDraft,
  DesignArtifacts,
  MaterializationJournal,
  MaterializationResult,
} from './types'
import type { WorkInstructionDraft } from './multidomain-types'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { BaseItem } from '@/items/types/base'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { DesignService } from '@/services/DesignService'
import { CheckoutService } from '@/services/CheckoutService'
import { AppError, ConflictError } from '@/errors'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  designs,
  itemRelationships,
  items,
  programMembers,
  programs,
} from '@/db/schema'
import {
  lifecycleDefinitions,
  lifecycleInstances,
} from '@/db/schema/lifecycles'
import { designSessionFiles } from '@/db/schema/design-engine'
import { vaultFiles } from '@/db/schema/vault'
import { BranchService } from '@/services/BranchService'
import {
  overrideItemTypeConfig,
  seedStandardPartLifecycle,
} from '@/__tests__/fixtures/lifecycles'

// Import to register item types
import '@/items/registerItemTypes.server'

// Unique ECO workflow definition ID for this test file, so it doesn't race with
// other test files that seed their own ChangeOrder workflows against the shared DB.
const CHANGE_ORDER_WORKFLOW_ID = '00000000-0000-4000-8000-0000000001d3'

// Minimal ChangeOrder workflow so ChangeOrderService.autoStartWorkflow() can
// start an instance in the initial (Draft) state during eco_required materialization.
const changeOrderWorkflowDefinition = {
  states: [
    { id: 'Draft', name: 'Draft', isInitial: true, isFinal: false },
    { id: 'InReview', name: 'InReview', isInitial: false, isFinal: false },
    {
      id: 'Approved',
      name: 'Approved',
      isInitial: false,
      isFinal: true,
      finalKind: 'release',
    },
  ],
  transitions: [
    { id: 't1', name: 'Submit', fromStateId: 'Draft', toStateId: 'InReview' },
    {
      id: 't2',
      name: 'Approve',
      fromStateId: 'InReview',
      toStateId: 'Approved',
    },
  ],
  applicableItemTypes: ['ChangeOrder'],
}

/** A procedure for the root assembly, with one step: enough to be written. */
const DRAFTED_INSTRUCTION: WorkInstructionDraft = {
  id: 'wi-asm-1',
  kind: 'assembly',
  outputTempId: 'asm-1',
  name: 'Assemble the bracket',
  description: 'Fasten the base plate.',
  instances: [],
  steps: [
    {
      id: 's1',
      operation: 'Fasten',
      title: 'Drive the screws',
      text: 'Drive the four screws.',
      adds: [],
      consumes: [{ tempId: 'part-2', name: 'M4 Screw', quantity: 4 }],
      tools: [],
      checks: [],
    },
  ],
  status: 'drafted',
}

function buildArtifacts(): DesignArtifacts {
  const bom: BomDraft = {
    rootAssembly: {
      tempId: 'asm-1',
      name: 'Bracket Assembly',
      isNew: true,
      quantity: 1,
      partType: 'Manufacture',
      children: [
        {
          tempId: 'part-1',
          name: 'Base Plate',
          isNew: true,
          quantity: 1,
          partType: 'Manufacture',
          material: 'Aluminum 6061',
          children: [],
          requirementTempIds: ['req-1'],
          rationale: 'Structural base',
          confidence: 0.9,
        },
        {
          tempId: 'part-2',
          name: 'M4 Screw',
          isNew: true,
          quantity: 4,
          partType: 'Purchase',
          children: [],
          requirementTempIds: [],
          rationale: 'Fastening',
          confidence: 0.95,
        },
      ],
      requirementTempIds: ['req-1'],
      rationale: 'Top-level assembly',
      confidence: 0.9,
    },
    proposedParts: [],
    requirementsCoverage: { 'req-1': ['part-1'] },
    uncoveredRequirements: [],
    validationIssues: [],
  }

  return {
    description: 'A bracket assembly for mounting sensors',
    requirements: [
      {
        tempId: 'req-1',
        name: 'Holds 1kg load',
        description: 'The assembly must support a 1kg load',
        requirementType: 'Functional',
        priority: 'high',
        verificationMethod: 'Test',
        rationale: 'Primary use case',
        confidence: 0.9,
        source: 'ai',
      },
    ],
    bom,
    clarifications: [],
    userMessages: [],
  }
}

describe('MaterializationService', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let actor: MaterializationActor
  let programId: string

  beforeAll(async () => {
    await testDb.setup()

    // System user + Part lifecycle (gives Parts a 'release' action from Draft).
    await seedStandardPartLifecycle(testDb.db)

    // The ChangeOrder workflow each test points the item type at, so that
    // autoStartWorkflow() resolves one for the ECO change type.
    await testDb.db
      .insert(lifecycleDefinitions)
      .values({
        id: CHANGE_ORDER_WORKFLOW_ID,
        name: 'ECO - Materialize Test Workflow',
        version: 1,
        workflowType: 'strict',
        definition: changeOrderWorkflowDefinition,
        isActive: true,
        lifecycleType: 'Driving',
      })
      .onConflictDoNothing()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    // In the test's own transaction: the row is shared with every other suite,
    // and an interrupted run cannot leave it pointing at this suite's workflow
    await overrideItemTypeConfig(testDb.db, 'ChangeOrder', {
      lifecycleDefinitionId: CHANGE_ORDER_WORKFLOW_ID,
      lifecyclesByChangeType: {
        ECO: CHANGE_ORDER_WORKFLOW_ID,
        ECN: CHANGE_ORDER_WORKFLOW_ID,
        Deviation: CHANGE_ORDER_WORKFLOW_ID,
        MCO: CHANGE_ORDER_WORKFLOW_ID,
      },
    })

    user = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    actor = { userId: user.id, keyScope: null }

    const [program] = await testDb.db
      .insert(programs)
      .values({
        name: 'Sensor Platform',
        code: `PROG-${Date.now()}`,
        createdBy: user.id,
      })
      .returning()
    programId = program!.id
    await testDb.db.insert(programMembers).values({
      programId,
      userId: user.id,
      role: 'lead',
      canCreateEco: true,
      canManageDesigns: true,
    })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function createSession(designId?: string): Promise<DesignSession> {
    const session = await DesignSessionService.create(user.id, {
      description: 'A bracket assembly for mounting sensors',
      programId,
      designId,
    })
    const artifacts = buildArtifacts()
    await DesignSessionService.updateArtifacts(session.id, artifacts)
    return { ...session, artifacts }
  }

  it('creates a new design with all items in Draft on main, matching the previewed plan', async () => {
    const session = await createSession()

    const preview = await MaterializationService.preview(session)
    expect(preview.plan.mode).toBe('create_design')
    expect(preview.plan.supported).toBe(true)
    expect(preview.plan.initialState).toBe('Draft')
    expect(preview.plan.targetBranch).toBe('main')
    expect(preview.plan.programName).toBe('Sensor Platform')
    expect(preview.newPartsCount).toBe(3)
    expect(preview.newRequirementsCount).toBe(1)
    expect(preview.bomRelationshipsCount).toBe(2)

    const result = await MaterializationService.execute(session, actor)

    // Execution matches the previewed plan
    expect(result.mode).toBe(preview.plan.mode)
    expect(result.initialState).toBe('Draft')
    expect(result.createdItems).toHaveLength(
      preview.newPartsCount + preview.newRequirementsCount,
    )
    expect(result.bomRelationshipsCreated).toBe(preview.bomRelationshipsCount)

    // A new design exists in the session's program
    const [design] = await testDb.db
      .select()
      .from(designs)
      .where(eq(designs.id, result.designId))
    expect(design).toBeDefined()
    expect(design!.programId).toBe(programId)
    expect(result.designName).toBe(design!.name)

    // Invariant: every created item is in Draft state on the new design
    const createdIds = result.createdItems.map((i) => i.itemId)
    const createdRows = await testDb.db
      .select()
      .from(items)
      .where(inArray(items.id, createdIds))
    expect(createdRows).toHaveLength(createdIds.length)
    for (const row of createdRows) {
      expect(row.state).toBe('Draft')
      expect(row.designId).toBe(result.designId)
    }

    // BOM relationships persisted between the created parts
    const rels = await testDb.db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.relationshipType, 'BOM'),
          inArray(itemRelationships.sourceId, createdIds),
        ),
      )
    expect(rels).toHaveLength(preview.bomRelationshipsCount)

    // Session is completed and points at the materialized design
    const fresh = await DesignSessionService.getById(session.id)
    expect(fresh?.materializedDesignId).toBe(result.designId)
    expect(fresh?.status).toBe('completed')
  })

  it('creates no work instruction where the deployment has no writer for its content', async () => {
    // The item type alone is not enough: a procedure's operations and steps
    // live in the tables of the module that owns the type, written by the
    // writer a composition root registers. This suite registers none, so a
    // drafted procedure must leave nothing behind — not an item with no
    // content, and not a failure either.
    expect(instructionContentWriter()).toBeUndefined()

    const session = await createSession()
    const artifacts: DesignArtifacts = {
      ...buildArtifacts(),
      workInstructions: { instructions: [DRAFTED_INSTRUCTION] },
    }
    await DesignSessionService.updateArtifacts(session.id, artifacts)

    const result = await MaterializationService.execute(
      { ...session, artifacts },
      actor,
    )

    expect(result.workInstructions).toBeUndefined()
    expect(
      result.createdItems.filter((item) => item.itemType === 'WorkInstruction'),
    ).toEqual([])
    const rows = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.designId, result.designId),
          eq(items.itemType, 'WorkInstruction'),
        ),
      )
    expect(rows).toEqual([])
  })

  it('never materializes a rejected requirement', async () => {
    const session = await createSession()
    const artifacts = session.artifacts!
    artifacts.requirements.push({
      tempId: 'req-rejected',
      name: 'Waterproof to IP68',
      description: 'Full submersion protection',
      requirementType: 'Constraint',
      priority: 'low',
      verificationMethod: 'Test',
      rationale: 'Speculative',
      confidence: 0.4,
      source: 'ai',
      reviewStatus: 'rejected',
      reviewNote: 'Out of scope for v1',
    })
    await DesignSessionService.updateArtifacts(session.id, artifacts)
    const updated = { ...session, artifacts }

    const preview = await MaterializationService.preview(updated)
    expect(preview.newRequirementsCount).toBe(1)
    expect(
      preview.items.find((i) => i.tempId === 'req-rejected'),
    ).toBeUndefined()

    const result = await MaterializationService.execute(updated, actor)
    expect(
      result.createdItems.find((i) => i.tempId === 'req-rejected'),
    ).toBeUndefined()
    expect(
      result.createdItems.filter((i) => i.itemType === 'Requirement'),
    ).toHaveLength(1)
  })

  it('adds items to an existing pre-release design instead of creating a new one', async () => {
    const design = await DesignService.create(
      {
        programId,
        name: 'Existing Design',
        code: `EX-${Date.now()}`,
        designType: 'Engineering',
      },
      user.id,
    )

    const session = await createSession(design.id)

    const preview = await MaterializationService.preview(session)
    expect(preview.plan.mode).toBe('add_to_design')
    expect(preview.plan.targetDesignId).toBe(design.id)
    expect(preview.plan.targetDesignName).toBe('Existing Design')

    const result = await MaterializationService.execute(session, actor)
    expect(result.designId).toBe(design.id)
    expect(result.mode).toBe('add_to_design')

    // No additional design was created in the program
    const programDesigns = await testDb.db
      .select({ id: designs.id })
      .from(designs)
      .where(eq(designs.programId, programId))
    expect(programDesigns).toHaveLength(1)

    // All created items are in Draft on the existing design
    const createdIds = result.createdItems.map((i) => i.itemId)
    const createdRows = await testDb.db
      .select()
      .from(items)
      .where(inArray(items.id, createdIds))
    for (const row of createdRows) {
      expect(row.state).toBe('Draft')
      expect(row.designId).toBe(design.id)
    }
  })

  it('materializes into a released design via an ECO, leaving main untouched', async () => {
    const design = await DesignService.create(
      {
        programId,
        name: 'Released Design',
        code: `REL-${Date.now()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    const designId = design.id

    // Release an item to put the design in post-release (protected) phase
    const releasedPart = await ItemService.create<BaseItem>(
      'Part',
      {
        name: 'Released Part',
        revision: 'A',
        itemType: 'Part',
        designId,
      },
      user.id,
    )
    await testDb.db
      .update(items)
      .set({ state: 'Released' })
      .where(eq(items.id, releasedPart.id!))

    const session = await createSession(designId)

    // The plan routes through an ECO (now a supported mode)
    const preview = await MaterializationService.preview(session)
    expect(preview.plan.mode).toBe('eco_required')
    expect(preview.plan.supported).toBe(true)
    expect(preview.plan.ecoName).toBeTruthy()

    const result = await MaterializationService.execute(session, actor)

    // Result reflects the ECO path
    expect(result.mode).toBe('eco_required')
    expect(result.ecoId).toBeTruthy()
    expect(result.ecoNumber).toBeTruthy()
    expect(result.createdItems).toHaveLength(
      preview.newPartsCount + preview.newRequirementsCount,
    )
    expect(result.bomRelationshipsCreated).toBe(preview.bomRelationshipsCount)

    // The ECO exists as a ChangeOrder item
    const [changeOrder] = await testDb.db
      .select()
      .from(items)
      .where(eq(items.id, result.ecoId!))
    expect(changeOrder).toBeDefined()
    expect(changeOrder!.itemType).toBe('ChangeOrder')

    // A design association with a dedicated ECO branch was created
    const [ecoDesign] = await testDb.db
      .select()
      .from(changeOrderDesigns)
      .where(
        and(
          eq(changeOrderDesigns.changeOrderId, result.ecoId!),
          eq(changeOrderDesigns.designId, designId),
        ),
      )
    expect(ecoDesign).toBeDefined()
    expect(ecoDesign!.branchId).toBeTruthy()
    const changeOrderBranchId = ecoDesign!.branchId!

    const [ecoBranch] = await testDb.db
      .select()
      .from(branches)
      .where(eq(branches.id, changeOrderBranchId))
    expect(ecoBranch!.branchType).toBe('eco')

    // Invariant: every created item is an 'added' working copy on the ECO branch
    const createdIds = result.createdItems.map((i) => i.itemId)
    const createdRows = await testDb.db
      .select()
      .from(items)
      .where(inArray(items.id, createdIds))
    const createdMasterIds = createdRows.map((r) => r.masterId)
    for (const row of createdRows) {
      expect(row.state).toBe('Draft')
    }

    const changeOrderBranchItems = await testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, changeOrderBranchId),
          inArray(branchItems.itemMasterId, createdMasterIds),
        ),
      )
    expect(changeOrderBranchItems).toHaveLength(createdIds.length)
    for (const bi of changeOrderBranchItems) {
      expect(bi.changeType).toBe('added')
    }

    // Invariant: the ECO lists exactly what its branch will merge. Every
    // created item — the requirement as much as the parts, though its
    // lifecycle releases from a state it is not created in — has one
    // affected-item row with the 'release' change action, and nothing else is
    // listed. Reviewers approve this list while the merge releases the branch,
    // and the merge refuses branch content the list omits, so a created item
    // without its row is one nobody reviewed and nothing can release.
    const affected = await testDb.db
      .select()
      .from(changeOrderAffectedItems)
      .where(eq(changeOrderAffectedItems.changeOrderId, result.ecoId!))
    expect(affected.map((a) => a.affectedItemId).sort()).toEqual(
      [...createdIds].sort(),
    )
    expect(affected.map((a) => a.affectedItemMasterId).sort()).toEqual(
      [...createdMasterIds].sort(),
    )
    for (const a of affected) {
      expect(a.changeAction).toBe('release')
    }

    // Invariant: main is untouched — none of the new items are on the main branch
    const [mainBranch] = await testDb.db
      .select()
      .from(branches)
      .where(
        and(eq(branches.designId, designId), eq(branches.branchType, 'main')),
      )
    const mainBranchItems = await testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, mainBranch!.id),
          inArray(branchItems.itemMasterId, createdMasterIds),
        ),
      )
    expect(mainBranchItems).toHaveLength(0)

    // Session is completed and points at the target design
    const fresh = await DesignSessionService.getById(session.id)
    expect(fresh?.materializedDesignId).toBe(designId)
    expect(fresh?.status).toBe('completed')
  })

  describe('journal-based resume (DE-3)', () => {
    /** Fail the first creation of the named item, then behave normally. */
    function failOnceOn(name: string) {
      const realCreate = ItemService.create.bind(ItemService)
      let failed = false
      return vi
        .spyOn(ItemService, 'create')
        .mockImplementation(async (type, data, userId, opts) => {
          if (!failed && data.name === name) {
            failed = true
            throw new Error(`injected failure creating ${name}`)
          }
          return realCreate(type, data, userId, opts)
        })
    }

    it('resumes a mid-tree failure with no duplicate items or edges, identical to a clean run', async () => {
      const session = await createSession()

      const spy = failOnceOn('M4 Screw')
      // Message match on purpose: this is the sentinel this test injected,
      // and pinning it is how we know the run died where we aimed it.
      await expect(
        MaterializationService.execute(session, actor),
      ).rejects.toThrow('injected failure')
      spy.mockRestore()

      // The failure is journaled with the completed steps preserved.
      let fresh = await DesignSessionService.getById(session.id)
      const journal = fresh?.materializationJournal
      expect(journal?.status).toBe('failed')
      expect(journal?.designId).toBeTruthy()
      expect(Object.keys(journal?.items ?? {}).length).toBeGreaterThan(0)

      // Re-run: resumes from the journal.
      const result = await MaterializationService.execute(session, actor)

      // Identical to a clean single run: 3 parts + 1 requirement, 2 edges.
      expect(result.createdItems).toHaveLength(4)
      expect(result.bomRelationshipsCreated).toBe(2)

      // No duplicates in the database: every created name appears once.
      const rows = await testDb.db
        .select({ id: items.id, name: items.name })
        .from(items)
        .where(eq(items.designId, result.designId))
      const names = rows.map((r) => r.name).sort()
      expect(names).toEqual([
        'Base Plate',
        'Bracket Assembly',
        'Holds 1kg load',
        'M4 Screw',
      ])

      const createdIds = rows.map((r) => r.id)
      const rels = await testDb.db
        .select()
        .from(itemRelationships)
        .where(
          and(
            eq(itemRelationships.relationshipType, 'BOM'),
            inArray(itemRelationships.sourceId, createdIds),
          ),
        )
      expect(rels).toHaveLength(2)

      // Success cleared the journal; only one design was created.
      fresh = await DesignSessionService.getById(session.id)
      expect(fresh?.materializationJournal).toBeNull()
      expect(fresh?.status).toBe('completed')
      const programDesigns = await testDb.db
        .select({ id: designs.id })
        .from(designs)
        .where(eq(designs.programId, programId))
      expect(programDesigns).toHaveLength(1)
    })

    it('resumes an eco_required failure with exactly one ECO and one workflow start', async () => {
      const design = await DesignService.create(
        {
          programId,
          name: 'Released Design',
          code: `RELJ-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const releasedPart = await ItemService.create<BaseItem>(
        'Part',
        {
          name: 'Released Part',
          revision: 'A',
          itemType: 'Part',
          designId: design.id,
        },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(eq(items.id, releasedPart.id!))

      const session = await createSession(design.id)

      // Fail on the first materialized item — after the ECO, its workflow,
      // and its branch already exist. On the ECO path items go through
      // createOnBranch, so the injection lives there.
      const realCreateOnBranch = ItemService.createOnBranch.bind(ItemService)
      let injected = false
      const spy = vi
        .spyOn(ItemService, 'createOnBranch')
        .mockImplementation(async (type, data, branchId, message, userId) => {
          if (!injected && data.name === 'Holds 1kg load') {
            injected = true
            throw new Error('injected failure creating Holds 1kg load')
          }
          return realCreateOnBranch(type, data, branchId, message, userId)
        })
      // Message match on purpose: this is the sentinel this test injected,
      // and pinning it is how we know the run died where we aimed it.
      await expect(
        MaterializationService.execute(session, actor),
      ).rejects.toThrow('injected failure')
      spy.mockRestore()

      const journal = (await DesignSessionService.getById(session.id))
        ?.materializationJournal
      expect(journal?.status).toBe('failed')
      expect(journal?.ecoId).toBeTruthy()
      expect(journal?.ecoWorkflowStarted).toBe(true)
      expect(journal?.ecoBranchId).toBeTruthy()

      const result = await MaterializationService.execute(session, actor)
      expect(result.ecoId).toBe(journal?.ecoId)
      expect(result.createdItems).toHaveLength(4)

      // Exactly one ChangeOrder exists for this materialization.
      const changeOrderRows = await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(eq(items.itemType, 'ChangeOrder'), eq(items.createdBy, user.id)),
        )
      expect(changeOrderRows).toHaveLength(1)
    })

    it("neither repeats nor removes a line an earlier run recorded on main's assembly", async () => {
      const design = await DesignService.create(
        {
          programId,
          name: 'Released Design',
          code: `RELM-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const assembly = await ItemService.create<BaseItem>(
        'Part',
        {
          name: 'Released Assembly',
          revision: '-',
          itemType: 'Part',
          designId: design.id,
        },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ state: 'Released', revision: 'A' })
        .where(eq(items.id, assembly.id!))

      const session = await createSession(design.id)
      const artifacts = buildArtifacts()
      artifacts.requirements = []
      artifacts.bom!.rootAssembly.isNew = false
      artifacts.bom!.rootAssembly.existingItemId = assembly.id
      await DesignSessionService.updateArtifacts(session.id, artifacts)

      // Stopped before the second part, as a run that wrote its lines on
      // main's row would have been.
      const realCreateOnBranch = ItemService.createOnBranch.bind(ItemService)
      const spy = vi
        .spyOn(ItemService, 'createOnBranch')
        .mockImplementation(async (type, data, ...rest) => {
          if (data.name === 'M4 Screw') throw new Error('injected failure')
          return realCreateOnBranch(type, data, ...rest)
        })
      await expect(
        MaterializationService.execute({ ...session, artifacts }, actor),
      ).rejects.toThrow('injected failure')
      spy.mockRestore()
      const failed = (await DesignSessionService.getById(session.id))!
      const journal = failed.materializationJournal!
      const plate = journal.items['part-1']!
      // Written as that run left it: no service puts a line to an item of a
      // change order on main's row any more.
      await testDb.db.insert(itemRelationships).values({
        sourceId: assembly.id!,
        targetId: plate.itemId,
        relationshipType: 'BOM',
        quantity: '1',
        createdBy: user.id,
      })
      await DesignSessionService.saveMaterializationJournal(session.id, {
        ...journal,
        relationships: ['asm-1->part-1'],
      })
      const childrenOf = async (itemId: string) =>
        (
          await testDb.db
            .select({ name: items.name })
            .from(itemRelationships)
            .innerJoin(items, eq(items.id, itemRelationships.targetId))
            .where(eq(itemRelationships.sourceId, itemId))
        )
          .map((row) => row.name)
          .sort()

      const result = await MaterializationService.execute(
        (await DesignSessionService.getById(session.id))!,
        actor,
      )

      expect(result.bomRelationshipsCreated).toBe(2)
      expect(await childrenOf(assembly.id!)).toEqual(['Base Plate'])
      const [copy] = await testDb.db
        .select({ id: branchItems.currentItemId })
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, journal.ecoBranchId!),
            eq(branchItems.itemMasterId, assembly.masterId!),
          ),
        )
      expect(copy!.id).not.toBe(assembly.id)
      expect(await childrenOf(copy!.id!)).toEqual(['Base Plate', 'M4 Screw'])
    })

    it('a concurrent double-execute admits exactly one run', async () => {
      const session = await createSession()

      const outcomes = await Promise.allSettled([
        MaterializationService.execute(session, actor),
        MaterializationService.execute(session, actor),
      ])

      const rejected = outcomes.filter((o) => o.status === 'rejected')
      expect(outcomes.length - rejected.length).toBe(1)
      expect(rejected).toHaveLength(1)
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictError,
      )

      // The winner produced one complete tree, no duplicates.
      const fresh = await DesignSessionService.getById(session.id)
      expect(fresh?.status).toBe('completed')
      const rows = await testDb.db
        .select({ name: items.name })
        .from(items)
        .where(eq(items.designId, fresh!.materializedDesignId!))
      expect(rows).toHaveLength(4)
    })

    it('takes over a stale running journal instead of refusing forever', async () => {
      const session = await createSession()

      // A crashed run left a 'running' journal past the staleness window.
      await DesignSessionService.saveMaterializationJournal(session.id, {
        status: 'running',
        startedAt: new Date(
          Date.now() -
            DesignSessionService.MATERIALIZATION_CLAIM_STALE_MS -
            60_000,
        ).toISOString(),
        items: {},
        relationships: [],
      })

      const result = await MaterializationService.execute(session, actor)
      expect(result.createdItems).toHaveLength(4)
      expect(
        (await DesignSessionService.getById(session.id))
          ?.materializationJournal,
      ).toBeNull()
    })
  })

  describe('crash-window reconciliation (AI2-5)', () => {
    /**
     * Rewind a session to the state a crash *between* a step's database write
     * and its journal write leaves behind: the rows are all committed, but
     * the journal has never heard of the named steps.
     *
     * That window is what the journal alone cannot cover — it records the
     * steps that completed, so a step it omits is indistinguishable from one
     * that never ran. Building the journal back from a real run's result and
     * then deleting entries reproduces exactly that ambiguity, without having
     * to kill a process mid-transaction.
     */
    async function rewindJournal(
      sessionId: string,
      result: MaterializationResult,
      forget: {
        items?: Array<string>
        relationships?: Array<string>
        eco?: boolean
      },
    ): Promise<void> {
      const forgottenItems = forget.items ?? []
      const journal: MaterializationJournal = {
        status: 'failed',
        startedAt: new Date().toISOString(),
        designId: result.designId,
        designName: result.designName ?? null,
        ...(forget.eco
          ? {}
          : {
              ecoId: result.ecoId,
              ecoNumber: result.ecoNumber,
              ecoWorkflowStarted: result.ecoId !== undefined,
            }),
        items: Object.fromEntries(
          result.createdItems
            .filter((i) => !forgottenItems.includes(i.tempId))
            .map((i) => [
              i.tempId,
              {
                itemId: i.itemId,
                itemNumber: i.itemNumber,
                itemType: i.itemType,
                name: i.name,
              },
            ]),
        ),
        relationships: forget.relationships ?? [],
      }
      await DesignSessionService.saveMaterializationJournal(sessionId, journal)
    }

    it('adopts an item created in the crash window instead of minting a second one', async () => {
      const session = await createSession()
      const first = await MaterializationService.execute(session, actor)

      const screw = first.createdItems.find((i) => i.tempId === 'part-2')
      expect(screw).toBeDefined()

      // 'M4 Screw' is in the database; the journal never learned about it,
      // nor about the BOM edge that hangs off it.
      await rewindJournal(session.id, first, {
        items: ['part-2'],
        relationships: ['asm-1->part-1'],
      })

      const second = await MaterializationService.execute(session, actor)

      // Invariant: one item for that tempId, carrying the number the first
      // run minted — a second create would have minted a second number.
      const resumed = second.createdItems.find((i) => i.tempId === 'part-2')
      expect(resumed?.itemId).toBe(screw!.itemId)
      expect(resumed?.itemNumber).toBe(screw!.itemNumber)

      const screwRows = await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(eq(items.designId, first.designId), eq(items.name, 'M4 Screw')),
        )
      expect(screwRows).toHaveLength(1)

      // Nothing else duplicated either: still one design, four items, two edges.
      const allRows = await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(eq(items.designId, first.designId))
      expect(allRows).toHaveLength(4)

      const programDesigns = await testDb.db
        .select({ id: designs.id })
        .from(designs)
        .where(eq(designs.programId, programId))
      expect(programDesigns).toHaveLength(1)

      const rels = await testDb.db
        .select()
        .from(itemRelationships)
        .where(
          and(
            eq(itemRelationships.relationshipType, 'BOM'),
            inArray(
              itemRelationships.sourceId,
              allRows.map((r) => r.id),
            ),
          ),
        )
      expect(rels).toHaveLength(2)
    })

    it('adopts the design created in the crash window rather than making a second one', async () => {
      const session = await createSession()
      const first = await MaterializationService.execute(session, actor)

      // The design (and every item on it) exists; the journal knows none of it.
      await DesignSessionService.saveMaterializationJournal(session.id, {
        status: 'failed',
        startedAt: new Date().toISOString(),
        items: {},
        relationships: [],
      })

      const second = await MaterializationService.execute(session, actor)
      expect(second.designId).toBe(first.designId)

      const programDesigns = await testDb.db
        .select({ id: designs.id })
        .from(designs)
        .where(eq(designs.programId, programId))
      expect(programDesigns).toHaveLength(1)

      const allRows = await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(eq(items.designId, first.designId))
      expect(allRows).toHaveLength(4)
    })

    it('adopts the ECO and its workflow instance, minting neither a second time', async () => {
      const design = await DesignService.create(
        {
          programId,
          name: 'Released Design',
          code: `RELC-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const releasedPart = await ItemService.create<BaseItem>(
        'Part',
        {
          name: 'Released Part',
          revision: 'A',
          itemType: 'Part',
          designId: design.id,
        },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(eq(items.id, releasedPart.id!))

      const session = await createSession(design.id)
      const first = await MaterializationService.execute(session, actor)
      expect(first.ecoId).toBeTruthy()

      const instancesBefore = await testDb.db
        .select({ id: lifecycleInstances.id })
        .from(lifecycleInstances)
        .where(eq(lifecycleInstances.itemId, first.ecoId!))
      expect(instancesBefore).toHaveLength(1)

      // The ECO, its workflow instance, its branch and all four items exist;
      // the journal remembers none of them.
      await rewindJournal(session.id, first, {
        eco: true,
        items: first.createdItems.map((i) => i.tempId),
      })

      const second = await MaterializationService.execute(session, actor)

      // Invariant: the same ECO, the same workflow instance, the same items.
      expect(second.ecoId).toBe(first.ecoId)
      expect(second.ecoNumber).toBe(first.ecoNumber)

      const changeOrderRows = await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(eq(items.itemType, 'ChangeOrder'), eq(items.createdBy, user.id)),
        )
      expect(changeOrderRows).toHaveLength(1)

      const instancesAfter = await testDb.db
        .select({ id: lifecycleInstances.id })
        .from(lifecycleInstances)
        .where(eq(lifecycleInstances.itemId, first.ecoId!))
      expect(instancesAfter).toHaveLength(1)
      expect(instancesAfter[0]!.id).toBe(instancesBefore[0]!.id)

      for (const created of first.createdItems) {
        const again = second.createdItems.find(
          (i) => i.tempId === created.tempId,
        )
        expect(again?.itemId).toBe(created.itemId)
        expect(again?.itemNumber).toBe(created.itemNumber)
      }
    })

    it('adopts nothing that stands outside the design it is filling', async () => {
      const release = async (designId: string) => {
        const part = await ItemService.create<BaseItem>(
          'Part',
          { name: 'Released', revision: 'A', itemType: 'Part', designId },
          user.id,
        )
        await testDb.db
          .update(items)
          .set({ state: 'Released' })
          .where(eq(items.id, part.id!))
      }
      const makeDesign = async (label: string) =>
        (
          await DesignService.create(
            {
              programId,
              name: label,
              code: `${label.toUpperCase()}-${Date.now()}`,
              designType: 'Engineering',
            },
            user.id,
          )
        ).id
      const target = await makeDesign('Target')
      const elsewhere = await makeDesign('Elsewhere')
      await release(target)

      const session = await createSession(target)
      const first = await MaterializationService.execute(session, actor)

      // Older than anything the run made, and carrying its markers: a part of
      // another design, and a change order for that design
      const mark = async (itemId: string, tempId: string) => {
        await testDb.db
          .update(items)
          .set({
            createdAt: new Date(0),
            attributes: { materializationKey: `${session.id}:${tempId}` },
          })
          .where(eq(items.id, itemId))
        return itemId
      }
      const strangerPart = await mark(
        (
          await ItemService.create<BaseItem>(
            'Part',
            {
              name: 'Not ours',
              revision: '-',
              itemType: 'Part',
              designId: elsewhere,
            },
            user.id,
          )
        ).id!,
        'part-2',
      )
      const strangerOrder = await mark(
        (
          await ChangeOrderService.create(
            { revision: '-', changeType: 'ECO', name: 'Not ours' },
            [elsewhere],
            user.id,
          )
        ).id!,
        '__eco__',
      )
      await rewindJournal(session.id, first, {
        eco: true,
        items: first.createdItems.map((i) => i.tempId),
      })

      const second = await MaterializationService.execute(session, actor)

      expect(second.ecoId).toBe(first.ecoId)
      expect(second.ecoId).not.toBe(strangerOrder)
      const adopted = second.createdItems.map((i) => i.itemId)
      expect(adopted).not.toContain(strangerPart)
      expect(adopted.sort()).toEqual(
        first.createdItems.map((i) => i.itemId).sort(),
      )
    })

    it('keeps a concurrent artifacts edit that lands while materialization runs', async () => {
      const session = await createSession()

      // A reviewer's PATCH — a compare-and-set write against the version it
      // read, exactly as the route does it — lands after execute() took its
      // artifacts snapshot. Hooked onto the last step before the final
      // artifacts write, which is the window the defect lived in.
      const realSet =
        DesignSessionService.setMaterializedDesign.bind(DesignSessionService)
      const spy = vi
        .spyOn(DesignSessionService, 'setMaterializedDesign')
        .mockImplementation(async (id, designId) => {
          const live = await DesignSessionService.getById(id)
          await DesignSessionService.updateArtifacts(
            id,
            {
              ...live!.artifacts!,
              itemComments: [
                {
                  id: 'ic-1',
                  targetType: 'bom_node',
                  targetTempId: 'part-1',
                  text: 'check the fit before release',
                  createdAt: new Date().toISOString(),
                  stage: 'bom_review',
                },
              ],
            },
            live!.artifactsVersion,
          )
          return realSet(id, designId)
        })

      const result = await MaterializationService.execute(session, actor)
      spy.mockRestore()

      // Invariant: both writes survive. The result is recorded (the CAD stage
      // reads its tempId→itemId map from it) and the comment is still there.
      const fresh = await DesignSessionService.getById(session.id)
      expect(fresh?.artifacts?.materializationResult?.designId).toBe(
        result.designId,
      )
      expect(
        fresh?.artifacts?.materializationResult?.createdItems,
      ).toHaveLength(4)
      expect(fresh?.artifacts?.itemComments).toHaveLength(1)
      expect(fresh?.artifacts?.itemComments?.[0]?.id).toBe('ic-1')
    })
  })

  /**
   * Staged files (data integrity). A session generates its geometry before it
   * has items; materialization is what hangs each file on the item its BOM
   * node became. Invariants: every current file reaches exactly one vault row
   * on the right item and branch, a superseded or foreign file reaches none,
   * and a resumed run attaches nothing twice.
   */
  describe('staged file attachment', () => {
    async function stageFile(
      sessionId: string,
      nodeTempId: string | null,
      kind: string,
      name: string,
    ) {
      const [row] = await testDb.db
        .insert(designSessionFiles)
        .values({
          sessionId,
          nodeTempId,
          kind,
          fileName: `${name}.step`,
          mimeType: 'application/step',
          fileSize: 2048,
          fileHash: name.padEnd(64, '0').slice(0, 64),
          storagePath: `cad-output/${name}/${name}.step`,
          metadata: { software: 'freecad', script: `# ${name}` },
        })
        .returning()
      return row!
    }

    /** A session whose part and root assembly each have a current STEP. */
    async function createSessionWithGeometry(designId?: string) {
      const session = await createSession(designId)
      const part = await stageFile(session.id, 'part-1', 'part_step', 'base')
      // The part was regenerated once: this row is no longer the node's file.
      const superseded = await stageFile(
        session.id,
        'part-1',
        'part_step',
        'base-old',
      )
      const assembly = await stageFile(
        session.id,
        'asm-1',
        'assembly_step',
        'bracket-assembly',
      )
      // Staged for a node the BOM does not have (removed after a reopen).
      const orphan = await stageFile(
        session.id,
        'gone',
        'part_step',
        'removed-part',
      )

      const artifacts = buildArtifacts()
      const root = artifacts.bom!.rootAssembly
      root.assemblyComposition = {
        status: 'complete',
        assemblyStepFileKey: assembly.id,
      }
      root.children[0]!.cadGeneration = {
        status: 'complete',
        generationMethod: 'freecad',
        stepFileKey: part.id,
      }
      await DesignSessionService.updateArtifacts(session.id, artifacts)
      return {
        session: { ...session, artifacts },
        part,
        superseded,
        assembly,
        orphan,
      }
    }

    async function vaultRowsAt(storagePath: string) {
      return testDb.db
        .select()
        .from(vaultFiles)
        .where(eq(vaultFiles.storagePath, storagePath))
    }

    async function stagedRow(id: string) {
      const [row] = await testDb.db
        .select()
        .from(designSessionFiles)
        .where(eq(designSessionFiles.id, id))
      return row!
    }

    it('attaches each current file once, to the item its node became, on main', async () => {
      const { session, part, superseded, assembly, orphan } =
        await createSessionWithGeometry()

      // Before: the session has files and the program has no design at all.
      expect(
        await testDb.db
          .select({ id: designs.id })
          .from(designs)
          .where(eq(designs.programId, programId)),
      ).toHaveLength(0)

      const result = await MaterializationService.execute(session, actor)
      expect(result.attachedFiles).toBe(2)

      const itemFor = (tempId: string) =>
        result.createdItems.find((i) => i.tempId === tempId)!.itemId
      const main = await BranchService.getMainBranch(result.designId)

      for (const [staged, tempId] of [
        [part, 'part-1'],
        [assembly, 'asm-1'],
      ] as const) {
        const rows = await vaultRowsAt(staged.storagePath)
        expect(rows).toHaveLength(1)
        const row = rows[0]!
        expect(row.itemId).toBe(itemFor(tempId))
        expect(row.branchId).toBe(main!.id)
        expect(row.fileCategory).toBe('cad_model')
        expect(row.fileHash).toBe(staged.fileHash)
        expect(row.isLatestVersion).toBe(true)
        // What the worker recorded beside the file travels with it.
        expect(row.cadMetadata).toMatchObject({ software: 'freecad' })
        expect((await stagedRow(staged.id)).materializedVaultFileId).toBe(
          row.id,
        )
      }

      // A superseded STEP and a file for a node that is not in the BOM stay
      // staged: nothing in PLM points at their bytes.
      for (const staged of [superseded, orphan]) {
        expect(await vaultRowsAt(staged.storagePath)).toHaveLength(0)
        expect((await stagedRow(staged.id)).materializedVaultFileId).toBeNull()
      }
    })

    it('attaches on the ECO branch when the design is released', async () => {
      const design = await DesignService.create(
        {
          programId,
          name: 'Released Design',
          code: `RELF-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const releasedPart = await ItemService.create<BaseItem>(
        'Part',
        {
          name: 'Released Part',
          revision: 'A',
          itemType: 'Part',
          designId: design.id,
        },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(eq(items.id, releasedPart.id!))

      const { session, part } = await createSessionWithGeometry(design.id)
      const result = await MaterializationService.execute(session, actor)
      expect(result.mode).toBe('eco_required')

      const [ecoDesign] = await testDb.db
        .select()
        .from(changeOrderDesigns)
        .where(
          and(
            eq(changeOrderDesigns.changeOrderId, result.ecoId!),
            eq(changeOrderDesigns.designId, design.id),
          ),
        )
      const rows = await vaultRowsAt(part.storagePath)
      expect(rows).toHaveLength(1)
      // On the ECO's branch, with the item: nothing reaches main unreleased.
      expect(rows[0]!.branchId).toBe(ecoDesign!.branchId)
    })

    it('attaches nothing twice when a run that had attached its files is resumed', async () => {
      const { session, part, assembly } = await createSessionWithGeometry()

      // Die on the step right after the files are attached, so the journal
      // is left 'failed' with every file already on its item.
      const spy = vi
        .spyOn(DesignSessionService, 'setMaterializedDesign')
        .mockRejectedValueOnce(new Error('injected failure after attach'))
      await expect(
        MaterializationService.execute(session, actor),
      ).rejects.toThrow('injected failure after attach')
      spy.mockRestore()

      const firstPass = {
        part: (await stagedRow(part.id)).materializedVaultFileId,
        assembly: (await stagedRow(assembly.id)).materializedVaultFileId,
      }
      expect(firstPass.part).toBeTruthy()
      expect(firstPass.assembly).toBeTruthy()

      const result = await MaterializationService.execute(session, actor)

      // Identical to a clean run, and the same vault rows as the first pass.
      expect(result.attachedFiles).toBe(2)
      for (const [staged, vaultFileId] of [
        [part, firstPass.part],
        [assembly, firstPass.assembly],
      ] as const) {
        const rows = await vaultRowsAt(staged.storagePath)
        expect(rows).toHaveLength(1)
        expect(rows[0]!.id).toBe(vaultFileId)
        expect((await stagedRow(staged.id)).materializedVaultFileId).toBe(
          vaultFileId,
        )
      }
    })

    it('a resumed run does not attach to a version released since the failed one', async () => {
      const design = await DesignService.create(
        {
          programId,
          name: 'Released Between Runs',
          code: `RBR-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const { session, part } = await createSessionWithGeometry(design.id)
      const spy = vi
        .spyOn(DesignSessionFileService, 'attachToItems')
        .mockRejectedValueOnce(new Error('injected failure'))
      await expect(
        MaterializationService.execute(session, actor),
      ).rejects.toThrow('injected failure')
      spy.mockRestore()
      const created = (await DesignSessionService.getById(session.id))!
        .materializationJournal!.items['part-1']!
      await testDb.db
        .update(items)
        .set({ state: 'Released', revision: 'A' })
        .where(eq(items.id, created.itemId))

      const result = await MaterializationService.execute(
        (await DesignSessionService.getById(session.id))!,
        actor,
      )

      const [file] = await vaultRowsAt(part.storagePath)
      expect(file!.itemId).not.toBe(created.itemId)
      const [holder] = await testDb.db
        .select({ branchId: branchItems.branchId })
        .from(branchItems)
        .where(eq(branchItems.currentItemId, file!.itemId))
      expect(holder!.branchId).toBe(
        (await ChangeOrderService.getChangeOrderDesigns(result.ecoId!))[0]!
          .branchId,
      )
    })

    it.each(['line', 'file'] as const)(
      'adds no %s to an item released since the run created it',
      async (what) => {
        const { session, part } = await createSessionWithGeometry()
        const released = async (itemId: string) => {
          await testDb.db
            .update(items)
            .set({ state: 'Released', revision: 'A' })
            .where(eq(items.id, itemId))
          return itemId
        }
        let itemId = ''
        if (what === 'line') {
          const add = ItemService.addRelationship.bind(ItemService)
          vi.spyOn(ItemService, 'addRelationship').mockImplementation(
            async (...args) => {
              if (args[2] === 'BOM') itemId = await released(args[0])
              return add(...args)
            },
          )
        } else {
          const attach = DesignSessionFileService.attachToItems.bind(
            DesignSessionFileService,
          )
          vi.spyOn(
            DesignSessionFileService,
            'attachToItems',
          ).mockImplementation(async (args) => {
            itemId = await released(args.tempIdToItemId.get('part-1')!)
            return attach(args)
          })
        }

        try {
          await expect(
            MaterializationService.execute(session, actor),
          ).rejects.toBeInstanceOf(ConflictError)
        } finally {
          vi.restoreAllMocks()
        }

        if (what === 'line') {
          const lines = await testDb.db
            .select()
            .from(itemRelationships)
            .where(eq(itemRelationships.sourceId, itemId))
          expect(
            lines.filter((line) => line.relationshipType === 'BOM'),
          ).toEqual([])
        } else {
          expect(await vaultRowsAt(part.storagePath)).toEqual([])
        }
      },
    )

    it('a resumed run puts no file on an item somebody else has checked out since', async () => {
      const design = await DesignService.create(
        {
          programId,
          name: 'Held Between Runs',
          code: `HBR-${Date.now()}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const { session, part } = await createSessionWithGeometry(design.id)
      const spy = vi
        .spyOn(DesignSessionFileService, 'attachToItems')
        .mockRejectedValueOnce(new Error('injected failure'))
      await expect(
        MaterializationService.execute(session, actor),
      ).rejects.toThrow('injected failure')
      spy.mockRestore()
      const failed = (await DesignSessionService.getById(session.id))!
      const created = await ItemService.findById(
        failed.materializationJournal!.items['part-1']!.itemId,
      )
      const { user: other } = await insertTestUserWithRole(
        testDb.db,
        'Power User',
      )
      await CheckoutService.checkout(
        {
          itemMasterId: created!.masterId,
          branchId: (await BranchService.getMainBranch(design.id))!.id,
        },
        other.id,
      )

      await expect(
        MaterializationService.execute(failed, actor),
      ).rejects.toThrow(AppError)

      expect(await vaultRowsAt(part.storagePath)).toEqual([])
    })

    it('a resumed run attaches only what the failed run had not', async () => {
      const { session, part, assembly } = await createSessionWithGeometry()

      // The failed run got as far as the part's file and no further.
      const realAttach = DesignSessionFileService.attachToItems.bind(
        DesignSessionFileService,
      )
      const spy = vi
        .spyOn(DesignSessionFileService, 'attachToItems')
        .mockImplementationOnce(async (args) => {
          const partOnly = structuredClone(args.artifacts)
          partOnly.bom!.rootAssembly.assemblyComposition = undefined
          await realAttach({ ...args, artifacts: partOnly })
          throw new Error('injected failure between files')
        })
      await expect(
        MaterializationService.execute(session, actor),
      ).rejects.toThrow('injected failure between files')
      spy.mockRestore()

      const partVaultFileId = (await stagedRow(part.id)).materializedVaultFileId
      expect(partVaultFileId).toBeTruthy()
      expect((await stagedRow(assembly.id)).materializedVaultFileId).toBeNull()

      const result = await MaterializationService.execute(session, actor)

      expect(result.attachedFiles).toBe(2)
      const partRows = await vaultRowsAt(part.storagePath)
      expect(partRows.map((r) => r.id)).toEqual([partVaultFileId])
      const assemblyRows = await vaultRowsAt(assembly.storagePath)
      expect(assemblyRows).toHaveLength(1)
      expect(assemblyRows[0]!.itemId).toBe(
        result.createdItems.find((i) => i.tempId === 'asm-1')!.itemId,
      )
    })
  })
})
