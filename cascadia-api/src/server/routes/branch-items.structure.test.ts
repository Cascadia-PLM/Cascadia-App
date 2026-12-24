// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * An item's lines over HTTP, when two change orders both changed them.
 *
 * What the merge does with each line is pinned in
 * `services/structure-merge.release.test.ts`. This file is about what a client
 * is told and may answer: the refusal is the only thing between a person and a
 * release that drops the other order's lines, so it has to arrive in the
 * envelope every client reads, name the line, and take back an answer made of
 * nothing but what it sent.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/branch-items.structure.test.ts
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
import { ErrorCode } from '@cascadia/commons/errors/codes'
import branchItemsRoutes from './branch-items'
import changeOrderRoutes from './change-orders'
import itemRoutes from './items'
import type {
  FieldConflict,
  ItemConflict,
} from '@cascadia/commons/services/types/conflicts'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { errorResponseSchema } from '@/api/openapi-helpers'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { ItemTypeRegistry } from '@/items/registry'
import '@/items/registerItemTypes.server'

describe('the lines two change orders both changed, over HTTP', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  const app = new Hono()
    .route('/api/v1/branch-items', branchItemsRoutes)
    .route('/api/v1/change-orders', changeOrderRoutes)
    .route('/api/v1/items', itemRoutes)
  let cookie: string
  let a: Order
  let b: Order

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    await s.start()
    const session = await SessionManager.createSession(s.user.id)
    cookie = `session=${session.sessionToken}`

    for (const name of ['ASM', 'BOLT', 'SUB', 'FRAME']) await s.part(name)
    await s.document('SPEC')
    await s.addOnMain('ASM', { to: 'BOLT', quantity: '11' })
    await s.addOnMain('ASM', { to: 'SPEC', type: 'Reference' })
    await s.releaseAll()
    a = await s.order('A')
    b = await s.order('B')
    await s.open(a, 'ASM')
    await s.open(b, 'ASM')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --- requests -------------------------------------------------------------

  const send = (path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  const rebase = async (resolutions?: Record<string, unknown>) =>
    send(`/branch-items/${(await s.rowOn(b.branchId, 'ASM')).id}/rebase`, {
      newBaseItemId: await s.onMain('ASM'),
      ...(resolutions && { resolutions }),
    })

  const pull = async () =>
    send(
      `/branch-items/${(await s.rowOn(b.branchId, 'ASM')).id}/pull-from-main`,
      { mainItemId: await s.onMain('ASM') },
    )

  /** The one conflict that names an item, however it is worded. */
  function about(conflicts: Array<FieldConflict>, name: string): FieldConflict {
    const { itemNumber } = s.item(name)
    const found = conflicts.filter((c) => c.fieldName.includes(itemNumber))
    expect(found, `conflicts about ${itemNumber}`).toHaveLength(1)
    return found[0]!
  }

  /** A and B set different quantities, B drops the document, A releases. */
  async function bothChange(): Promise<void> {
    await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
    await s.change(
      a,
      'ASM',
      { to: 'SPEC', type: 'Reference' },
      { metadata: { note: 'sheet 22' } },
    )
    await s.change(b, 'ASM', { to: 'BOLT' }, { quantity: '33' })
    await s.remove(b, 'ASM', { to: 'SPEC', type: 'Reference' })
    await s.release(a)
  }

  // --------------------------------------------------------------------------

  it('a rebase answers 409 with the lines in question, and the same words answer it', async () => {
    await bothChange()
    const before = await s.linesOn(b, 'ASM')

    const refused = await rebase()
    expect(refused.status).toBe(409)
    const body = (await refused.json()) as {
      data: { fieldConflicts: Array<FieldConflict> }
    }
    expect(errorResponseSchema.parse(body).error.code).toBe(
      ErrorCode.MERGE_CONFLICT,
    )
    const bolt = about(body.data.fieldConflicts, 'BOLT')
    const spec = about(body.data.fieldConflicts, 'SPEC')
    expect(JSON.stringify(spec.ourValue)).toMatch(/removed/i)
    expect(await s.linesOn(b, 'ASM')).toEqual(before)

    // One answer is not both.
    const half = await rebase({ [bolt.fieldName]: bolt.theirValue })
    expect(half.status).toBe(409)
    expect(await s.linesOn(b, 'ASM')).toEqual(before)

    const accepted = await rebase({
      [bolt.fieldName]: bolt.theirValue,
      [spec.fieldName]: spec.ourValue,
    })
    expect(accepted.status).toBe(200)
    await s.release(b)
    expect(await s.linesOnMain('ASM')).toEqual(['BOM BOLT, qty 22'])
  })

  it('a pull refuses lines both changed, and writes nothing', async () => {
    await bothChange()
    const before = await s.linesOn(b, 'ASM')

    const refused = await pull()
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(refused.status).toBeLessThan(500)
    errorResponseSchema.parse(await refused.json())
    expect(await s.linesOn(b, 'ASM')).toEqual(before)
  })

  it.each([
    ['a rebase', rebase],
    ['a pull', pull],
  ])('%s that takes in one-sided lines answers 200', async (_, request) => {
    await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
    await s.remove(b, 'ASM', { to: 'SPEC', type: 'Reference' })
    await s.release(a)

    expect((await request()).status).toBe(200)
    expect(await s.linesOn(b, 'ASM')).toEqual(['BOM BOLT, qty 22'])
  })

  it('the conflict list names the lines, and resolve-conflicts takes a choice for each', async () => {
    await bothChange()

    const listed = await send(`/change-orders/${b.id}/conflicts`)
    expect(listed.status).toBe(200)
    const { data } = (await listed.json()) as {
      data: { conflicts: Array<ItemConflict> }
    }
    const [conflict] = data.conflicts.filter((c) => c.severity === 'error')
    if (!conflict) throw new Error('nothing blocks the release')
    const bolt = about(conflict.fieldConflicts, 'BOLT')
    const spec = about(conflict.fieldConflicts, 'SPEC')

    const resolved = await send(`/change-orders/${b.id}/resolve-conflicts`, {
      resolutions: [
        {
          itemId: conflict.itemMasterId,
          resolution: 'keep_ours',
          fieldResolutions: {
            [bolt.fieldName]: 'ours',
            [spec.fieldName]: 'theirs',
          },
        },
      ],
    })
    expect(resolved.status).toBe(200)

    await s.release(b)
    expect(await s.linesOnMain('ASM')).toEqual([
      'BOM BOLT, qty 33',
      'Reference SPEC, with {"note":"sheet 22"}',
    ])
  })

  it('resolve-conflicts takes choices made one by one without one for the item, and not none at all', async () => {
    await bothChange()
    const { masterId } = s.item('ASM')
    const settle = (answer: Record<string, unknown>) =>
      send(`/change-orders/${b.id}/resolve-conflicts`, {
        resolutions: [{ itemId: masterId, ...answer }],
      })
    const { data } = (await (
      await send(`/change-orders/${b.id}/conflicts`)
    ).json()) as { data: { conflicts: Array<ItemConflict> } }
    const [conflict] = data.conflicts.filter((c) => c.severity === 'error')
    const bolt = about(conflict!.fieldConflicts, 'BOLT')
    const spec = about(conflict!.fieldConflicts, 'SPEC')

    expect((await settle({})).status).toBe(400)
    expect((await settle({ fieldResolutions: {} })).status).toBe(400)

    // Settles only some of its items, which is a 207
    const partly = await settle({
      fieldResolutions: { [bolt.fieldName]: 'ours' },
    })
    expect(partly.status).toBe(207)
    expect(JSON.stringify(await partly.json())).toContain(spec.fieldName)

    const settled = await settle({
      fieldResolutions: {
        [bolt.fieldName]: 'theirs',
        [spec.fieldName]: 'ours',
      },
    })
    expect(settled.status).toBe(200)
    expect(await s.linesOn(b, 'ASM')).toEqual(['BOM BOLT, qty 22'])
  })

  it('the release preview refuses, and names a line only main has', async () => {
    await s.add(a, 'ASM', { to: 'FRAME' })
    await s.edit(b, 'ASM', { description: 'described by B' })
    await s.release(a)

    const preview = await send(`/change-orders/${b.id}/release`)
    expect(preview.status).toBe(200)
    const { data } = (await preview.json()) as {
      data: { canRelease: boolean }
    }
    expect(data.canRelease).toBe(false)
    expect(JSON.stringify(data)).toContain(s.item('FRAME').itemNumber)
  })

  // A page can show any revision of the assembly, and each has an Edit button.
  it.each(['its current', 'an older'])(
    'an assembly checked out from %s revision is never released without its lines',
    async (which) => {
      const older = await s.onMain('ASM')
      await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
      await s.release(a)
      const main = await s.linesOnMain('ASM')
      const c = await s.order('C')

      const id = which === 'an older' ? older : await s.onMain('ASM')
      const answer = await send(`/items/${id}/checkout`, {
        branchId: c.branchId,
      })
      // Refusing an old revision would be an answer too. Taking it and then
      // releasing an empty assembly is not.
      expect(answer.status).toBeLessThan(500)
      if (answer.ok) await s.release(c)

      expect(await s.linesOnMain('ASM')).toEqual(main)
    },
  )

  describe('a merge that would nest an assembly in itself', () => {
    beforeEach(async () => {
      await s.open(b, 'SUB')
      await s.add(b, 'SUB', { to: 'ASM' })
      await s.edit(b, 'ASM', { description: 'described by B' })
      await s.add(a, 'ASM', { to: 'SUB' })
      await s.release(a)
    })

    it.each([
      ['a rebase', rebase],
      ['a pull', pull],
    ])('is refused by %s with a reason, not a crash', async (_, request) => {
      const refused = await request()

      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(refused.status).toBeLessThan(500)
      errorResponseSchema.parse(await refused.json())
    })

    it('is reported by resolve-conflicts as that item failing, with a reason', async () => {
      const answer = await send(`/change-orders/${b.id}/resolve-conflicts`, {
        resolutions: [
          { itemId: s.item('ASM').masterId, resolution: 'keep_theirs' },
        ],
      })

      expect(answer.status).toBe(207)
      const { data } = (await answer.json()) as {
        data: { results: Array<{ success: boolean; error?: string }> }
      }
      expect(data.results).toEqual([
        expect.objectContaining({
          success: false,
          error: expect.stringMatching(/\S/) as unknown,
        }),
      ])
    })
  })
})
