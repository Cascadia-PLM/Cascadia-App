// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Part import job — what the job was told its caller may do
 *
 * Security gate. The route answers whether the caller may change parts that
 * are there already, for the credential they came with, and the job carries
 * the answer: the user's own roles, which an API key may have been narrower
 * than, do not decide again here. What the import does with the answer is
 * covered in `cascadia-api/src/import/ImportService.branch-parents.test.ts`.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/bulk-create.test.ts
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
import { TestDatabase } from '@test/helpers/db'
import { insertTestUserWithRole } from '@test/fixtures/users'
import { itemRelationships, programs } from '@cascadia/api/db/schema'
import { takeFirst } from '@cascadia/api/db/take-first'
import { ItemService } from '@cascadia/api/items/services/ItemService'
import { importPartsPayloadSchema } from '@cascadia/api/jobs/definitions/import/types'
import { DesignService } from '@cascadia/api/services/DesignService'
import { importPartsHandler } from './bulk-create'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { JobContext } from '@cascadia/api/jobs/types'

import '@cascadia/api/items/registerItemTypes.server'

/** A context that records nothing — progress and log calls are not under test. */
function jobContext(): JobContext {
  return {
    jobId: randomUUID(),
    attempt: 1,
    updateProgress: () => Promise.resolve(),
    log: {
      debug: () => Promise.resolve(),
      info: () => Promise.resolve(),
      warn: () => Promise.resolve(),
      error: () => Promise.resolve(),
    },
    signal: new AbortController().signal,
  }
}

describe('importPartsHandler', () => {
  const testDb = new TestDatabase()

  beforeAll(async () => {
    await testDb.setup()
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

  it.each([
    ['may', true, 1],
    ['may not', false, 0],
    ['is not said to be allowed to', undefined, 0],
  ])(
    'writes under a part that is there when its caller %s',
    async (_, mayUpdateParts, linesWritten) => {
      // The role allows it in every case; only the job's answer differs
      const { user } = await insertTestUserWithRole(testDb.db, 'Power User')
      const code = randomUUID().slice(0, 8).toUpperCase()
      const program = takeFirst(
        await testDb.db
          .insert(programs)
          .values({
            name: 'Import Job Program',
            code: `IJP-${code}`,
            createdBy: user.id,
          })
          .returning(),
      )
      const design = await DesignService.create(
        {
          programId: program.id,
          name: 'Import Job Design',
          code: `IJD-${code}`,
          designType: 'Engineering',
        },
        user.id,
      )
      const assembly = await ItemService.create<BaseItem>(
        'Part',
        {
          itemType: 'Part',
          name: 'Assembly',
          itemNumber: `ASM-${code}`,
          revision: '-',
          designId: design.id,
        },
        user.id,
      )

      const result = await importPartsHandler.execute(
        importPartsPayloadSchema.parse({
          userId: user.id,
          mayUpdateParts,
          request: {
            designId: design.id,
            rows: [
              { name: 'New', itemNumber: `NEW-${code}`, partType: 'Purchase' },
            ],
            bomRelationships: [
              {
                parentItemNumber: `ASM-${code}`,
                childItemNumber: `NEW-${code}`,
                quantity: 1,
              },
            ],
          },
        }),
        jobContext(),
      )

      expect(result).toMatchObject({ successCount: 1 })
      expect(
        await testDb.db
          .select()
          .from(itemRelationships)
          .where(eq(itemRelationships.sourceId, assembly.id!)),
      ).toHaveLength(linesWritten)
    },
  )
})
