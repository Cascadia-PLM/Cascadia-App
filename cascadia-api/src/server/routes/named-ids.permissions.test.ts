// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a create or update body names is the caller's to open
 *
 * Security gate. An item can carry the id of something else: the definition
 * it is a usage of, the program it is filed under, a file. The server answers
 * from that id afterwards, so whoever sends one must be able to open what it
 * names, by every door that turns a body into an item: the generic routes, a
 * type's own, both batches and the assistant's tools.
 *
 * The other half is that an id the row already carries claims nothing. An
 * issue two programs share stays editable for a member of either, who sends
 * the whole issue back with one word changed.
 *
 * The item types of the module packages register their own fields; their
 * suites pin those, and `cascadia-app/src/integration/item-body-gates.test.ts`
 * walks every field of every type for one nobody thought of.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/named-ids.permissions.test.ts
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
  vi,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import changeOrdersRoutes from './change-orders'
import designsRoutes from './designs'
import filesRoutes from './files'
import issuesRoutes from './issues'
import itemsRoutes from './items'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { TwoPrograms } from '@/__tests__/fixtures/two-programs'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  attachFile,
  makeItem,
  requestsTo,
  seedTwoPrograms,
} from '@/__tests__/fixtures/two-programs'
import { searchDesignsHandler } from '@/ai/tools/handlers'
import { createItemHandler, updateItemHandler } from '@/ai/tools/write-handlers'
import { items, vaultFiles } from '@/db/schema'
import { ItemService } from '@/items/services/ItemService'
import { RabbitMQClient } from '@/jobs/rabbitmq/client'
import { DesignService } from '@/services/DesignService'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('ids named in an item body', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(
    new Hono()
      .route('/api/v1/change-orders', changeOrdersRoutes)
      .route('/api/v1/designs', designsRoutes)
      .route('/api/v1/files', filesRoutes)
      .route('/api/v1/items', itemsRoutes)
      .route('/api/v1/issues', issuesRoutes),
  )

  let people: TwoPrograms
  /** What the owner's program holds, and each type's fields can name. */
  let named: { partId: string; taskId: string; fileId: string }

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    // `submit` connects before it writes the row, and no broker runs in CI
    vi.spyOn(RabbitMQClient, 'connect').mockResolvedValue(undefined)
    vi.spyOn(RabbitMQClient, 'publish').mockResolvedValue(undefined)

    people = await seedTwoPrograms(testDb)
    const { owner, home } = people
    const part = await makeItem('Part', { designId: home.designId }, owner.id)
    const task = await makeItem('Task', { designId: home.designId }, owner.id)
    named = {
      partId: part.id,
      taskId: task.id,
      fileId: await attachFile(testDb, part.id, owner.id),
    }
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testDb.rollback()
  })

  /** Every field of core's types that names something, and a home value. */
  const FIELDS: Array<[string, string, () => unknown]> = [
    ['Issue', 'programId', () => people.home.programId],
    ['Issue', 'designIds', () => [people.home.designId]],
    ['Issue', 'affectedItemIds', () => [named.partId]],
    ['Task', 'programId', () => people.home.programId],
    ['Task', 'parentTaskId', () => named.taskId],
    ['Document', 'fileId', () => named.fileId],
  ]
  const ON_CREATE: typeof FIELDS = [
    ...FIELDS,
    ['Part', 'usageOf', () => named.partId],
  ]
  // No edit moves a task to another program or parent; issues have no batch
  const ON_UPDATE = FIELDS.filter(([itemType]) => itemType !== 'Task')
  const IN_BATCH = ON_CREATE.filter(([itemType]) => itemType !== 'Issue')

  /** A new item of the type in the outsider's own design. */
  const ownItem = (itemType: string, extra: Record<string, unknown> = {}) => ({
    name: `Own ${itemType}`,
    revision: '-',
    ...(itemType !== 'Issue' && { designId: people.away.designId }),
    ...(itemType === 'Part' && { partType: 'Manufacture' }),
    ...extra,
  })

  async function madeBy(user: TestUser): Promise<number> {
    const rows = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.createdBy, user.id))
    return rows.length
  }

  describe('on a create', () => {
    it.each(ON_CREATE)(
      'POST /items refuses a %s whose %s the caller may not open',
      async (itemType, field, value) => {
        const body = { itemType, ...ownItem(itemType, { [field]: value() }) }
        const before = await madeBy(people.outsider)

        const { status } = await as(people.outsider)(
          'POST',
          '/api/v1/items',
          body,
        )

        expect(status).toBe(403)
        expect(await madeBy(people.outsider)).toBe(before)
        // Reach, not the field: somebody at home in both may send the same
        const allowed = await as(people.both)('POST', '/api/v1/items', body)
        expect(allowed.status).toBe(201)
      },
    )

    it.each(IN_BATCH)(
      'POST /items/batch-create queues nothing that names a foreign %s.%s',
      async (itemType, field, value) => {
        const body = {
          items: [
            { itemType, data: ownItem(itemType) },
            { itemType, data: ownItem(itemType, { [field]: value() }) },
          ],
        }
        const send = (user: TestUser) =>
          as(user)('POST', '/api/v1/items/batch-create', body)

        expect((await send(people.outsider)).status).toBe(403)
        expect((await send(people.both)).status).toBe(202)
      },
    )

    it('a change order, which has its own route, is asked the same', async () => {
      const { outsider, away } = people
      const create = async (extra: object) =>
        (
          await as(outsider)('POST', '/api/v1/change-orders', {
            name: 'Own change',
            changeType: 'ECO',
            designIds: [away.designId],
            ...extra,
          })
        ).status

      expect(await create({ usageOf: named.partId })).toBe(403)
      expect(await create({})).toBe(201)
    })

    it('an id in capitals names the same thing', async () => {
      const create = async (user: TestUser) =>
        (
          await as(user)('POST', '/api/v1/items', {
            itemType: 'Part',
            ...ownItem('Part', { usageOf: named.partId.toUpperCase() }),
          })
        ).status

      expect(await create(people.outsider)).toBe(403)
      expect(await create(people.both)).toBe(201)
    })

    it('refuses a usage of anything but a definition of the same type', async () => {
      const { both, home } = people
      const usage = await makeItem(
        'Part',
        { designId: home.designId, usageOf: named.partId },
        both.id,
      )
      const create = (itemType: string, usageOf: string) =>
        as(both)('POST', '/api/v1/items', {
          itemType,
          ...ownItem(itemType, { usageOf }),
        })

      expect((await create('Part', usage.id)).status).toBe(400)
      expect((await create('Document', named.partId)).status).toBe(400)
      expect((await create('Part', randomUUID())).status).toBe(404)
      expect((await create('Part', named.partId)).status).toBe(201)
    })

    it.each(['manifestId', 'draftManifestId', 'buildArtifactFileId'])(
      'refuses a software item that arrives with a %s',
      async (field) => {
        const { owner, home } = people
        const body = (value: string | null) => ({
          itemType: 'Software',
          name: 'Firmware',
          revision: '-',
          designId: home.designId,
          [field]: value,
        })
        const create = (value: string | null) =>
          as(owner)('POST', '/api/v1/items', body(value))

        // Even its own: the source store sets it, and no request does
        expect((await create(named.fileId)).status).toBe(400)
        expect((await create(null)).status).toBe(201)
      },
    )
  })

  describe('on an update', () => {
    it.each(ON_UPDATE)(
      'PUT /items/:id refuses to point a %s at a %s the caller may not open',
      async (itemType, field, value) => {
        const own = await makeItem(
          itemType,
          ownItem(itemType, { programId: people.away.programId }),
          people.outsider.id,
        )
        const change = { [field]: value() }
        const put = (user: TestUser) =>
          as(user)('PUT', `/api/v1/items/${own.id}`, change)

        expect((await put(people.outsider)).status).toBe(403)
        const after = await ItemService.findById(own.id)
        expect(after).not.toMatchObject(change)
        expect((await put(people.both)).status).toBe(200)
      },
    )

    it.each(ON_UPDATE)(
      'POST /items/batch-update refuses the same row for %s.%s, and only it',
      async (itemType, field, value) => {
        const { outsider, away } = people
        const own = () =>
          makeItem(
            itemType,
            ownItem(itemType, { programId: away.programId }),
            outsider.id,
          )
        const [pointed, renamed] = [await own(), await own()]

        const { status, data } = await as(outsider)<{
          errors: Array<{ id: string }>
        }>('POST', '/api/v1/items/batch-update', {
          items: [
            { id: pointed.id, data: { [field]: value() } },
            { id: renamed.id, data: { name: 'Renamed' } },
          ],
        })

        expect(status).toBeLessThan(300)
        expect(data.errors.map((error) => error.id)).toEqual([pointed.id])
        expect((await ItemService.findById(renamed.id))?.name).toBe('Renamed')
      },
    )

    it('POST /items/batch-update does not write to an item the caller may not open', async () => {
      const { owner, outsider, home } = people
      const issue = await makeItem(
        'Issue',
        { programId: home.programId },
        owner.id,
      )
      const change = (id: string) => ({ id, data: { name: 'Overwritten' } })

      const { data } = await as(outsider)<{ errors: Array<{ id: string }> }>(
        'POST',
        '/api/v1/items/batch-update',
        { items: [change(issue.id), change(named.partId)] },
      )

      expect(data.errors.map((error) => error.id)).toEqual([
        issue.id,
        named.partId,
      ])
      for (const id of [issue.id, named.partId]) {
        expect((await ItemService.findById(id))?.name).not.toBe('Overwritten')
      }
    })

    it.each(['/api/v1/items', '/api/v1/issues'])(
      'PUT %s/:id saves an issue two programs share for a member of one',
      async (base) => {
        const { both, home, away, outsider } = people
        const shared = {
          programId: home.programId,
          designIds: [home.designId, away.designId],
          affectedItemIds: [named.partId],
        }
        const issue = await makeItem('Issue', shared, both.id)
        const put = (change: Record<string, unknown>) =>
          as(outsider)('PUT', `${base}/${issue.id}`, { ...shared, ...change })

        expect((await put({ name: 'Reworded' })).status).toBe(200)
        const saved = await ItemService.findById(issue.id)
        expect(saved).toMatchObject({ name: 'Reworded', ...shared })
        const inCapitals = [named.partId.toUpperCase()]
        expect((await put({ affectedItemIds: inCapitals })).status).toBe(200)

        // What it did not carry yet is a new claim, beside the ids it did
        const other = await makeItem(
          'Part',
          { designId: home.designId },
          both.id,
        )
        const added = [...shared.affectedItemIds, other.id]
        expect((await put({ affectedItemIds: added })).status).toBe(403)
      },
    )
  })

  it('a node of a CAD model is bound to a part the caller may open', async () => {
    const { outsider, both, away } = people
    const assembly = await makeItem(
      'Part',
      { designId: away.designId },
      outsider.id,
    )
    const model = await attachFile(testDb, assembly.id, outsider.id)
    await testDb.db
      .update(vaultFiles)
      .set({
        cadMetadata: {
          nodes: [{ nodeKey: 'Lid', name: 'Lid', path: ['Lid'] }],
        },
      })
      .where(eq(vaultFiles.id, model))
    const link = async (user: TestUser, partItemId: string) =>
      (
        await as(user)('PUT', `/api/v1/files/${model}/cad-nodes/link`, {
          nodeKey: 'Lid',
          partItemId,
        })
      ).status

    expect(await link(outsider, named.partId)).toBe(403)
    expect(await link(outsider, assembly.id)).toBe(200)
    expect(await link(both, named.partId)).toBe(200)
  })

  it('the design page names the design’s program and the reader’s own', async () => {
    const { home, away, outsider, both } = people
    // In no program, so open to everyone; its page still lists programs
    const shared = await DesignService.create(
      {
        name: 'Shared',
        code: `SHARED-${randomUUID().slice(0, 8).toUpperCase()}`,
      } as never,
      both.id,
    )
    const programsFor = async (user: TestUser, designId: string) => {
      const { data } = await as(user)<{
        design: { program: { id: string } | null }
        programs: Array<{ id: string }>
      }>('GET', `/api/v1/designs/${designId}/details`)
      return {
        own: data.design.program,
        listed: data.programs.map(({ id }) => id).sort(),
        fields: [...new Set(data.programs.flatMap(Object.keys))].sort(),
      }
    }

    const onShared = await programsFor(outsider, shared.id)
    expect(onShared.listed).toEqual([away.programId])
    expect(onShared.own).toBeNull()

    const onAway = await programsFor(both, away.designId)
    expect(onAway.own?.id).toBe(away.programId)
    expect(onAway.listed).toEqual([home.programId, away.programId].sort())
    expect(onAway.fields).toEqual(['code', 'id', 'name'])
  })

  describe('through the assistant', () => {
    it('search_designs answers for a program of the user’s only', async () => {
      const { outsider, owner, home } = people
      const found = async (user: TestUser, programId?: string) => {
        const answer = (await searchDesignsHandler(
          { programId },
          {
            userId: user.id,
          },
        )) as { designs: Array<{ id: string }>; total: number }
        expect(answer.designs.length).toBeLessThanOrEqual(answer.total)
        return answer.designs.map(({ id }) => id)
      }
      expect(await found(outsider, home.programId)).toEqual([])
      expect(await found(outsider)).not.toContain(home.designId)
      expect(await found(owner, home.programId)).toEqual([home.designId])
    })

    it('create_item and update_item refuse before showing a preview', async () => {
      const { outsider, both } = people
      const input = {
        itemType: 'Task',
        name: 'Filed elsewhere',
        programId: people.home.programId,
      }
      const own = await makeItem('Task', ownItem('Task'), outsider.id)
      const change = { itemId: own.id, programId: people.home.programId }

      const asked = async (user: TestUser) => [
        await createItemHandler(input, { userId: user.id }),
        await updateItemHandler(change, { userId: user.id }),
      ]

      for (const answer of await asked(outsider)) {
        expect(answer).toMatchObject({ requiresConfirmation: false })
        expect(answer).not.toHaveProperty('confirmationToken')
      }
      for (const answer of await asked(both)) {
        expect(answer).toMatchObject({ requiresConfirmation: true })
      }
    })
  })
})
