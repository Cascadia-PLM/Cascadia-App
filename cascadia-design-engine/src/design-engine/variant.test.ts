// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Variant tests — data-integrity gate.
 *
 * A variant shares with its source design every part the change left alone,
 * and only those. Both directions corrupt data: a changed part reused puts
 * the old part in the new design; an unchanged part duplicated gives two
 * designs two frames nobody can tell are one. The invariants:
 *
 * - A part is shared exactly when its definition, its geometry and everything
 *   beneath it are what the source left. The root never is.
 * - Sharing is derived on every reconciliation, so a part that changes after
 *   it was marked stops being shared.
 * - A changed definition drops that part's geometry and nothing else's.
 * - Materializing a variant creates no second copy of a shared part: the new
 *   design holds a usage of the source's item, and the source design is left
 *   exactly as it was.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/variant.test.ts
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
import { and, eq, inArray } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { MaterializationService } from './materialize'
import { DesignSessionService } from './session-service'
import { beginVariant, reconcileVariant } from './variant'
import { findBomNode } from './bom-mutations'
import type { MaterializationActor } from './materialize-access'
import type { BomNodeDraft, DesignArtifacts } from './types'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ValidationError } from '@/errors'
import { itemRelationships, items, programMembers, programs } from '@/db/schema'
import { designSessionFiles } from '@/db/schema/design-engine'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'

import '@/items/registerItemTypes.server'

function part(
  tempId: string,
  name: string,
  extra: Partial<BomNodeDraft> = {},
): BomNodeDraft {
  return {
    tempId,
    name,
    isNew: true,
    quantity: 1,
    partType: 'Manufacture',
    children: [],
    requirementTempIds: [],
    rationale: '',
    confidence: 0.9,
    ...extra,
  }
}

/**
 * A kart: a frame, a drive sub-assembly (engine + clutch) and a seat.
 * `file-*` keys stand for the staged geometry of each node.
 */
function buildArtifacts(): DesignArtifacts {
  return {
    description: 'A go-kart with a gas engine',
    requirements: [],
    bom: {
      rootAssembly: part('root', 'Go-Kart', {
        assemblyComposition: {
          status: 'complete',
          assemblyStepFileKey: 'file-root',
        },
        children: [
          part('frame', 'Frame', {
            material: 'Steel',
            cadGenerationHint: 'A welded tube frame',
            cadGeneration: { status: 'complete', stepFileKey: 'file-frame' },
          }),
          part('drive', 'Drive Assembly', {
            assemblyComposition: {
              status: 'complete',
              assemblyStepFileKey: 'file-drive',
            },
            children: [
              part('engine', 'Engine', {
                partType: 'Purchase',
                cadGenerationHint: 'A 212 cc engine envelope',
                cadGeneration: {
                  status: 'complete',
                  stepFileKey: 'file-engine',
                },
              }),
              part('clutch', 'Clutch', { partType: 'Purchase' }),
            ],
          }),
          part('seat', 'Seat', { partType: 'Purchase' }),
        ],
      }),
      proposedParts: [],
      requirementsCoverage: {},
      uncoveredRequirements: [],
      validationIssues: [],
    },
    clarifications: [],
    userMessages: [],
  }
}

const SOURCE_PARTS = ['root', 'frame', 'drive', 'engine', 'clutch', 'seat'].map(
  (tempId) => ({
    tempId,
    itemId: `item-${tempId}`,
    itemNumber: `PN-${tempId}`,
  }),
)

function variantOf(artifacts: DesignArtifacts): DesignArtifacts {
  beginVariant(artifacts, {
    sourceSessionId: 'source',
    sourceDesignId: 'design',
    sourceDescription: artifacts.description,
    changeBrief: 'make it electric',
    createdParts: SOURCE_PARTS,
  })
  return artifacts
}

function node(artifacts: DesignArtifacts, tempId: string): BomNodeDraft {
  const found = findBomNode(artifacts.bom!, tempId)
  if (!found) throw new Error(`no node ${tempId}`)
  return found.node
}

describe('reconcileVariant', () => {
  it('shares every part of an untouched design except its root', () => {
    const artifacts = variantOf(buildArtifacts())

    const summary = reconcileVariant(artifacts, { dropGeometry: true })

    for (const tempId of ['frame', 'drive', 'engine', 'clutch', 'seat']) {
      expect(node(artifacts, tempId).isNew).toBe(false)
      expect(node(artifacts, tempId).existingItemId).toBe(`item-${tempId}`)
    }
    // The root is the new design's own top assembly, whatever it contains.
    expect(node(artifacts, 'root').isNew).toBe(true)
    expect(node(artifacts, 'root').existingItemId).toBeUndefined()
    expect(summary).toMatchObject({ reused: 5, added: 0, removed: 0 })
    // Nothing was regenerated.
    expect(node(artifacts, 'frame').cadGeneration?.stepFileKey).toBe(
      'file-frame',
    )
  })

  it('makes a revised part, and every assembly above it, new — and nothing else', () => {
    const artifacts = variantOf(buildArtifacts())
    node(artifacts, 'engine').name = 'Electric Motor'
    node(artifacts, 'engine').cadGenerationHint = 'A 48 V motor envelope'

    reconcileVariant(artifacts, { dropGeometry: true })

    // The part itself: new, and its old geometry is gone.
    expect(node(artifacts, 'engine').isNew).toBe(true)
    expect(node(artifacts, 'engine').existingItemId).toBeUndefined()
    expect(node(artifacts, 'engine').cadGeneration).toBeUndefined()
    // The assembly that holds it is no longer the source's assembly.
    expect(node(artifacts, 'drive').isNew).toBe(true)
    expect(node(artifacts, 'drive').existingItemId).toBeUndefined()
    // Its sibling inside that assembly, and the parts beside it, still are.
    expect(node(artifacts, 'clutch').existingItemId).toBe('item-clutch')
    expect(node(artifacts, 'frame').existingItemId).toBe('item-frame')
    expect(node(artifacts, 'seat').existingItemId).toBe('item-seat')
    expect(node(artifacts, 'frame').cadGeneration?.stepFileKey).toBe(
      'file-frame',
    )
  })

  it('stops sharing an assembly that gained or lost a part', () => {
    const artifacts = variantOf(buildArtifacts())
    const drive = node(artifacts, 'drive')
    drive.children = drive.children.filter((c) => c.tempId !== 'clutch')
    drive.children.push(
      part('battery', 'Battery Pack', { partType: 'Purchase' }),
    )

    const summary = reconcileVariant(artifacts, { dropGeometry: true })

    expect(node(artifacts, 'drive').isNew).toBe(true)
    expect(node(artifacts, 'engine').existingItemId).toBe('item-engine')
    expect(node(artifacts, 'battery').isNew).toBe(true)
    expect(summary).toMatchObject({ added: 1, removed: 1 })
  })

  it('stops sharing a part whose geometry was regenerated after it was marked', () => {
    const artifacts = variantOf(buildArtifacts())
    reconcileVariant(artifacts, { dropGeometry: true })
    expect(node(artifacts, 'frame').existingItemId).toBe('item-frame')

    // A correction regenerates the frame: same definition, different file.
    node(artifacts, 'frame').cadGeneration = {
      status: 'complete',
      stepFileKey: 'file-frame-v2',
    }
    reconcileVariant(artifacts)

    expect(node(artifacts, 'frame').isNew).toBe(true)
    expect(node(artifacts, 'frame').existingItemId).toBeUndefined()
    // Reading the BOM must not throw the new geometry away.
    expect(node(artifacts, 'frame').cadGeneration?.stepFileKey).toBe(
      'file-frame-v2',
    )
    expect(node(artifacts, 'seat').existingItemId).toBe('item-seat')
  })

  it('stops sharing a part that is revised after it was marked', () => {
    const artifacts = variantOf(buildArtifacts())
    reconcileVariant(artifacts, { dropGeometry: true })

    node(artifacts, 'seat').name = 'Racing Seat'
    reconcileVariant(artifacts, { dropGeometry: true })

    expect(node(artifacts, 'seat').isNew).toBe(true)
    expect(node(artifacts, 'seat').existingItemId).toBeUndefined()
  })

  it('regenerates a revised part once, not on every later pass', () => {
    const artifacts = variantOf(buildArtifacts())
    node(artifacts, 'frame').cadGenerationHint = 'A frame with a battery tray'
    reconcileVariant(artifacts, { dropGeometry: true })
    expect(node(artifacts, 'frame').cadGeneration).toBeUndefined()

    // The CAD stage models it again; the BOM gate is then confirmed again.
    node(artifacts, 'frame').cadGeneration = {
      status: 'complete',
      stepFileKey: 'file-frame-electric',
    }
    reconcileVariant(artifacts, { dropGeometry: true })

    expect(node(artifacts, 'frame').cadGeneration?.stepFileKey).toBe(
      'file-frame-electric',
    )
    expect(node(artifacts, 'frame').isNew).toBe(true)
  })

  it('leaves a session that is not a variant alone', () => {
    const artifacts = buildArtifacts()
    expect(reconcileVariant(artifacts, { dropGeometry: true })).toBeNull()
    expect(node(artifacts, 'frame').isNew).toBe(true)
  })
})

describe('variant sessions', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let actor: MaterializationActor
  let programId: string

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    actor = { userId: user.id, keyScope: null }
    const [program] = await testDb.db
      .insert(programs)
      .values({
        name: 'Karts',
        code: `KART-${Date.now()}`,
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

  /** A session materialized into a design of its own. */
  async function materializedSource() {
    const session = await DesignSessionService.create(user.id, {
      description: 'A go-kart with a gas engine',
      programId,
    })
    // Without file keys: these tests are about items, and a key must name a
    // staged row to be copied.
    const artifacts = buildArtifacts()
    const strip = (n: BomNodeDraft) => {
      n.cadGeneration = undefined
      n.assemblyComposition = undefined
      n.children.forEach(strip)
    }
    strip(artifacts.bom!.rootAssembly)
    await DesignSessionService.updateArtifacts(session.id, artifacts)
    const result = await MaterializationService.execute(
      { ...session, artifacts },
      actor,
    )
    return { sessionId: session.id, result }
  }

  it('refuses to derive a variant from a session that has not materialized', async () => {
    const session = await DesignSessionService.create(user.id, {
      description: 'A go-kart',
      programId,
    })
    await DesignSessionService.updateArtifacts(session.id, buildArtifacts())

    await expect(
      DesignSessionService.deriveVariant(session.id, user.id, {
        changeBrief: 'make it electric',
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('starts at requirements with no design, no PLM linkage and files of its own', async () => {
    const { sessionId, result } = await materializedSource()
    await testDb.db.insert(designSessionFiles).values({
      sessionId,
      nodeTempId: 'frame',
      kind: 'part_step',
      fileName: 'frame.step',
      mimeType: 'model/step',
      fileSize: 10,
      fileHash: 'hash',
      storagePath: 'sessions/frame.step',
    })

    const variant = await DesignSessionService.deriveVariant(
      sessionId,
      user.id,
      { changeBrief: 'make it electric' },
    )

    expect(variant.stage).toBe('requirements_drafting')
    expect(variant.designId).toBeNull()
    expect(variant.materializedDesignId).toBeNull()
    expect(variant.forkedFromSessionId).toBe(sessionId)
    expect(variant.artifacts?.materializationResult).toBeUndefined()
    expect(variant.artifacts?.variant?.sourceDesignId).toBe(result.designId)
    expect(variant.artifacts?.description).toContain('make it electric')

    // Its own rows: a staged row is what a materialization claims.
    const rows = await testDb.db
      .select()
      .from(designSessionFiles)
      .where(eq(designSessionFiles.sessionId, variant.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]!.materializedVaultFileId).toBeNull()

    // The source still says what it built.
    const source = await DesignSessionService.getById(sessionId)
    expect(source?.artifacts?.materializationResult?.designId).toBe(
      result.designId,
    )
    expect(source?.artifacts?.variant).toBeUndefined()
  })

  it('materializes shared parts as usages of the source items, and only changed parts as new items', async () => {
    const { sessionId, result: sourceResult } = await materializedSource()
    const sourceItemId = (tempId: string) =>
      sourceResult.createdItems.find((i) => i.tempId === tempId)!.itemId
    const sourceItemsBefore = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.designId, sourceResult.designId))

    const variant = await DesignSessionService.deriveVariant(
      sessionId,
      user.id,
      { changeBrief: 'make it electric' },
    )
    const artifacts = variant.artifacts!
    // The change: the engine becomes a motor, and a battery is added.
    node(artifacts, 'engine').name = 'Electric Motor'
    node(artifacts, 'root').children.push(
      part('battery', 'Battery Pack', { partType: 'Purchase' }),
    )
    reconcileVariant(artifacts, { dropGeometry: true })
    await DesignSessionService.updateArtifacts(variant.id, artifacts)

    const result = await MaterializationService.execute(
      { ...variant, artifacts },
      actor,
    )

    // A design of its own.
    expect(result.designId).not.toBe(sourceResult.designId)

    // New items: the root, the drive assembly (it holds a changed part), the
    // motor and the battery. Nothing else was created as a part.
    const createdParts = result.createdItems
      .filter((i) => i.itemType === 'Part')
      .map((i) => i.tempId)
      .sort()
    expect(createdParts).toEqual(['battery', 'drive', 'engine', 'root'])

    // Shared parts: usages in the new design, of the source's items, under
    // the same numbers.
    const shared = new Map((result.sharedItems ?? []).map((i) => [i.tempId, i]))
    expect([...shared.keys()].sort()).toEqual(['clutch', 'frame', 'seat'])
    for (const [tempId, entry] of shared) {
      const [usage] = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, entry.itemId))
      const [definition] = await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, sourceItemId(tempId)))
      expect(usage!.designId).toBe(result.designId)
      expect(usage!.usageOf).toBe(definition!.id)
      expect(usage!.itemNumber).toBe(definition!.itemNumber)
    }

    // The new design's BOM reaches the shared parts through those usages.
    const newIds = new Map(result.createdItems.map((i) => [i.tempId, i.itemId]))
    const lines = await testDb.db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.relationshipType, 'BOM'),
          inArray(itemRelationships.sourceId, [
            newIds.get('root')!,
            newIds.get('drive')!,
          ]),
        ),
      )
    const targets = lines.map((l) => l.targetId).sort()
    expect(targets).toEqual(
      [
        shared.get('frame')!.itemId,
        shared.get('seat')!.itemId,
        shared.get('clutch')!.itemId,
        newIds.get('drive')!,
        newIds.get('engine')!,
        newIds.get('battery')!,
      ].sort(),
    )

    // The source design is exactly as it was: same items, nothing added.
    const sourceItemsAfter = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.designId, sourceResult.designId))
    expect(sourceItemsAfter.map((i) => i.id).sort()).toEqual(
      sourceItemsBefore.map((i) => i.id).sort(),
    )
  })

  it('shares the version the source has released since, not the draft it replaced', async () => {
    const { sessionId, result: sourceResult } = await materializedSource()
    const draftId = sourceResult.createdItems.find(
      (i) => i.tempId === 'frame',
    )!.itemId
    const variant = await DesignSessionService.deriveVariant(
      sessionId,
      user.id,
      { changeBrief: 'a different seat' },
    )
    const artifacts = variant.artifacts!
    node(artifacts, 'seat').name = 'Racing Seat'
    const shared = reconcileVariant(artifacts, { dropGeometry: true })
    await DesignSessionService.updateArtifacts(variant.id, artifacts)
    const changeOrder = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'Release the frame' },
      [sourceResult.designId],
      user.id,
    )
    await ChangeOrderService.checkoutItem(changeOrder.id!, draftId, user.id)
    await ChangeOrderMergeService.merge(changeOrder.id!, user.id)

    const result = await MaterializationService.execute(
      { ...variant, artifacts },
      actor,
    )

    const frame = result.sharedItems!.find((i) => i.tempId === 'frame')!
    const usage = alias(items, 'usage')
    const [definition] = await testDb.db
      .select({ revision: items.revision, isCurrent: items.isCurrent })
      .from(usage)
      .innerJoin(items, eq(items.id, usage.usageOf))
      .where(eq(usage.id, frame.itemId))
    expect(definition).toEqual({ revision: 'A', isCurrent: true })
    // And it is the source's part still, not one the variant brought in
    expect(artifacts.variant!.summary).toEqual(shared)
  })

  it('brings a wholly untouched sub-assembly across with its own BOM lines', async () => {
    const { sessionId, result: sourceResult } = await materializedSource()
    const variant = await DesignSessionService.deriveVariant(
      sessionId,
      user.id,
      { changeBrief: 'a different seat' },
    )
    const artifacts = variant.artifacts!
    node(artifacts, 'seat').name = 'Racing Seat'
    reconcileVariant(artifacts, { dropGeometry: true })
    await DesignSessionService.updateArtifacts(variant.id, artifacts)

    const result = await MaterializationService.execute(
      { ...variant, artifacts },
      actor,
    )

    const shared = new Map(
      (result.sharedItems ?? []).map((i) => [i.tempId, i.itemId]),
    )
    // The drive assembly and both of its parts came across as usages…
    expect([...shared.keys()].sort()).toEqual([
      'clutch',
      'drive',
      'engine',
      'frame',
    ])
    // …with the assembly's lines pointing at the usages, not at the source.
    const lines = await testDb.db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.relationshipType, 'BOM'),
          eq(itemRelationships.sourceId, shared.get('drive')!),
        ),
      )
    expect(lines.map((l) => l.targetId).sort()).toEqual(
      [shared.get('engine')!, shared.get('clutch')!].sort(),
    )
    // One usage per source item, however it was reached.
    const usages = await testDb.db
      .select({ usageOf: items.usageOf })
      .from(items)
      .where(eq(items.designId, result.designId))
    const definitions = usages
      .map((u) => u.usageOf)
      .filter((id): id is string => id !== null)
    expect(new Set(definitions).size).toBe(definitions.length)
    expect(definitions).toHaveLength(4)
    expect(sourceResult.createdItems.length).toBeGreaterThan(0)
  })
})
