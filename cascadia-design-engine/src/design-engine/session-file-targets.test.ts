// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where a materialized session's generated files may go
 *
 * Data integrity gate. A session materialized before its CAD was generated
 * attaches files straight to items. Those are the drafts it created, and only
 * for as long as they are drafts: a released version, and an assembly the
 * session merely reused, keep the files they have.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/session-file-targets.test.ts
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
import { assemblyFileTarget, sessionFileTargets } from './session-file-targets'
import { bomOf, existingPart, newPart } from './testing/materialize-fixtures'
import type { DesignArtifacts } from './types'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { items } from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('the files of a session that has its items', () => {
  const testDb = new TestDatabase()

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('go to the drafts it created, and to nothing else', async () => {
    const user = await insertTestUser(testDb.db)
    const unique = Date.now().toString(36).toUpperCase()
    const program = await ProgramService.create(
      { name: 'File Targets', code: `SFT-${unique}` },
      user.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'File Targets',
        code: `SFTD-${unique}`,
        designType: 'Engineering',
      },
      user.id,
    )
    const partNamed = async (name: string) =>
      (await ItemService.create<BaseItem>(
        'Part',
        { itemType: 'Part', name, revision: '-', designId: design.id },
        user.id,
      )) as PersistedItem
    const draft = await partNamed('Draft')
    const released = await partNamed('Released since')
    const reused = await partNamed('Reused')
    await testDb.db
      .update(items)
      .set({ state: 'Released', revision: 'A' })
      .where(eq(items.id, released.id))
    const created = (tempId: string, item: PersistedItem) => ({
      tempId,
      itemId: item.id,
      itemNumber: item.itemNumber,
      itemType: 'Part',
      name: item.name ?? '',
    })
    const artifacts: DesignArtifacts = {
      description: 'An assembly',
      requirements: [],
      bom: bomOf(newPart('draft')),
      clarifications: [],
      userMessages: [],
      materializationResult: {
        mode: 'create_design',
        designId: design.id,
        designName: design.name,
        initialState: 'Draft',
        createdItems: [created('draft', draft), created('released', released)],
        bomRelationshipsCreated: 0,
      },
    }

    const targets = await sessionFileTargets('unused', artifacts)

    const main = await BranchService.getMainBranch(design.id)
    expect(assemblyFileTarget(targets, newPart('draft'))).toEqual({
      itemId: draft.id,
      branchId: main!.id,
    })
    expect(assemblyFileTarget(targets, newPart('released'))).toBeNull()
    expect(
      assemblyFileTarget(targets, existingPart('reused', reused.id)),
    ).toBeNull()
  })
})
