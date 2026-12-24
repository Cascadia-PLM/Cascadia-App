// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Change orders that share parts of another design, released at the same
 * moment. Neither finds the other's items on main when it is checked, so the
 * release itself has to: whichever commits second uses what the first one put
 * there.
 *
 * Run: npx vitest run cascadia-api/src/services/duplicate-usages.race.test.ts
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
import { SharedParts } from '@/__tests__/fixtures/shared-parts'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import '@/items/registerItemTypes.server'

describe('change orders that share parts, released together', () => {
  const concurrent = new ConcurrentTestDatabase()
  let s: SharedParts
  let scope: { userId: string; designId: string }

  beforeAll(() => {
    concurrent.setup()
  })
  afterAll(async () => {
    await concurrent.teardown()
  })
  afterEach(async () => {
    await concurrent.cleanup()
  })

  beforeEach(async () => {
    const { user, programId, designId } = await concurrent.seedScope('shared')
    const library = await DesignService.create(
      {
        programId,
        name: 'Library',
        code: `LIB-${designId.slice(0, 8).toUpperCase()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    concurrent.trackDesign(library.id)
    scope = { userId: user.id, designId }
    s = new SharedParts(() => concurrent.db, {
      userId: user.id,
      libraryId: library.id,
      designId,
    })
    await s.define('SCREW')
    await s.define('PLATE', ['SCREW'])
    await s.define('PUMP-A', ['PLATE'])
    await s.define('PUMP-B', ['PLATE', 'SCREW'])
    await s.define('PUMP-C', ['SCREW'])
  })

  it('releases one of two different parts with one number, and closes only that order', async () => {
    const orders = []
    for (const name of ['Short', 'Long']) {
      const order = await s.order(name)
      await CheckoutService.createOnBranch(
        {
          itemType: 'Part',
          designId: scope.designId,
          itemNumber: 'BRACKET',
          name,
        },
        order.branchId,
        'Create',
        scope.userId,
      )
      orders.push(order)
    }

    const outcomes = await Promise.allSettled(
      orders.map((order) => s.release(order)),
    )
    expect(outcomes.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ])
    expect(await s.finished(...orders)).toEqual(
      outcomes.map(({ status }) => status === 'fulfilled'),
    )
    expect(await s.main()).toEqual(['BRACKET A Released'])
  }, 60_000)

  it.each([2, 3])(
    'leaves one item for each part when %i are released at once',
    async (count) => {
      const pumps = ['PUMP-A', 'PUMP-B', 'PUMP-C'].slice(0, count)
      const orders = []
      for (const pump of pumps) orders.push(await s.orderWith(pump, pump))

      await Promise.all(orders.map((order) => s.release(order)))

      expect(await s.main()).toEqual(
        ['PLATE', ...pumps, 'SCREW'].map((number) => `${number} A Released`),
      )
      const lines: Record<string, Array<string>> = {
        'PUMP-A': ['2 x PLATE A'],
        'PUMP-B': ['2 x PLATE A', '2 x SCREW A'],
        'PUMP-C': ['2 x SCREW A'],
      }
      for (const pump of pumps) {
        expect(await s.linesOnMain(pump)).toEqual(lines[pump])
      }
      expect(await s.brokenLines()).toEqual([])
      expect(await s.finished(...orders)).toEqual(orders.map(() => true))
    },
    60_000,
  )
})
