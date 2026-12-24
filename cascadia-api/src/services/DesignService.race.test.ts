// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Moving designs between programs under real concurrency
 *
 * Data-integrity and security gate. A move is decided on the program the
 * design is in, and the family rule on the program each of two rows is in, so
 * both are read-then-write. Two answers can be spoiled by a second request in
 * between: who was entitled to take the design away, with the record of where
 * it came from; and whether a family and its members are still in one program,
 * when the family moves while a design joins it.
 *
 * Which request wins is timing's choice and never asserted. Neither test can
 * exist under `TestDatabase`, where every query shares one connection and no
 * row lock is ever waited for.
 *
 * Run: npx vitest run cascadia-api/src/services/DesignService.race.test.ts
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { and, asc, eq } from 'drizzle-orm'
import { DesignService } from './DesignService'
import { ProgramService } from './ProgramService'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { domainEvents } from '@/db/schema'
import { ConflictError, ValidationError } from '@/errors'

// What a move imports when it gets there. Loaded first, so that two at once
// race for the design and not for a module the test runner is still evaluating.
import '@/auth/design-authority'

const ROUNDS = 6

describe('DesignService — moves between programs under real concurrency', () => {
  const concurrent = new ConcurrentTestDatabase()

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  afterEach(async () => {
    await concurrent.cleanup()
  })

  let sequence = 0
  const code = (label: string) =>
    `${label}${++sequence}-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

  async function seedPrograms(label: string) {
    const { user, programId } = await concurrent.seedScope(label)
    const another = async () => {
      const program = await ProgramService.create(
        { name: `Concurrent ${label}`, code: code('CRP') },
        user.id,
      )
      concurrent.trackProgram(program.id)
      return program.id
    }
    const createDesign = async (
      designType: 'Engineering' | 'Family',
      parentDesignId?: string,
    ) => {
      const design = await DesignService.create(
        {
          programId,
          name: label,
          code: code('CRD'),
          designType,
          parentDesignId,
        },
        user.id,
      )
      concurrent.trackDesign(design.id)
      return design.id
    }
    return { user, home: programId, another, createDesign }
  }

  /** The errors a request may lose a race with; anything else is a fault. */
  function expectLostOnlyTo(
    outcomes: Array<PromiseSettledResult<unknown>>,
    errors: Array<typeof ConflictError | typeof ValidationError>,
  ) {
    for (const outcome of outcomes) {
      if (outcome.status === 'fulfilled') continue
      expect(errors.some((error) => outcome.reason instanceof error)).toBe(true)
    }
    expect(outcomes.some((o) => o.status === 'fulfilled')).toBe(true)
  }

  it('records an unbroken line of moves when two are made at once', async () => {
    const { user, home, another, createDesign } = await seedPrograms('move')
    const targets = [await another(), await another()]

    for (let round = 0; round < ROUNDS; round++) {
      const designId = await createDesign('Engineering')

      expectLostOnlyTo(
        await Promise.allSettled(
          targets.map((programId) =>
            DesignService.update(designId, { programId }, user.id),
          ),
        ),
        [ConflictError],
      )

      const moves = await concurrent.db
        .select({ payload: domainEvents.payload })
        .from(domainEvents)
        .where(
          and(
            eq(domainEvents.designId, designId),
            eq(domainEvents.type, 'design.program_changed'),
          ),
        )
        .orderBy(asc(domainEvents.occurredAt))
      let at: unknown = home
      for (const { payload } of moves) {
        expect(payload.previousProgramId).toBe(at)
        at = payload.programId
      }
      expect((await DesignService.getById(designId))?.programId).toBe(at)
    }
  })

  it('keeps a family and its members in one program when it moves as one joins', async () => {
    const { user, another, createDesign } = await seedPrograms('family')
    const target = await another()

    for (let round = 0; round < ROUNDS; round++) {
      const familyId = await createDesign('Family')
      const joiningId = await createDesign('Engineering')
      let createdId: string | undefined

      expectLostOnlyTo(
        await Promise.allSettled([
          DesignService.update(familyId, { programId: target }, user.id),
          round % 2 === 0
            ? DesignService.setParent(joiningId, familyId, user.id)
            : createDesign('Engineering', familyId).then((id) => {
                createdId = id
              }),
        ]),
        [ConflictError, ValidationError],
      )

      const family = await DesignService.getById(familyId)
      for (const id of [joiningId, createdId]) {
        const member = id ? await DesignService.getById(id) : null
        if (member?.parentDesignId !== familyId) continue
        expect(member.programId).toBe(family?.programId)
      }
    }
  })
})
