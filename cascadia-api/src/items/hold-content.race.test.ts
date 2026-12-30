// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Editing an item at the moment a change order releases it
 *
 * Data-integrity gate. Whether an item may be edited is judged ahead of the
 * write, and a release reads what it is going to release ahead of releasing
 * it. Whatever falls between the two has to be settled one way or the other:
 * an edit that is accepted is part of what is released, and one that comes too
 * late is refused. An edit that is accepted and left out is work lost without
 * a word, and one that is accepted afterwards changes a released revision
 * under everybody who reads it.
 *
 * The first group places the release exactly between judgement and write, for
 * every way of writing. The second lets a release begin while a write is under
 * way. The rounds at the end leave the order to chance.
 *
 * An item leaves main's hands the moment a change order opens it as well: what
 * the order makes of it is released over what main has. So the same holds
 * there, and an edit of main is in the order's version, or is refused.
 *
 * Run: npx vitest run cascadia-api/src/items/hold-content.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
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
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Issue } from '@cascadia/commons/items/types/issue'
import type { Part } from '@cascadia/commons/items/types/part'
import { checkOutShared } from '@/__tests__/fixtures/shared-checkout'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { SessionManager } from '@/auth/session'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  itemRelationships,
  items,
  vaultFiles,
} from '@/db/schema'
import { AppError, ConflictError, ValidationError } from '@/errors'
import { ImportService } from '@/import/ImportService'
import { holdInOrder } from '@/items/hold-content'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemEditPolicy } from '@/items/services/ItemEditPolicy'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import fileRoutes from '@/server/routes/files'
import itemRoutes from '@/server/routes/items'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { CommitService } from '@/services/CommitService'
import { DesignService } from '@/services/DesignService'
import { DesignTransferService } from '@/services/DesignTransferService'
import { LifecycleService } from '@/services/LifecycleService'
import { setInDesignStructure } from '@/services/design-structure-writes'
import { FileService } from '@/vault/services/FileService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import '@/items/registerItemTypes.server'

/** Where an item is edited: on main, or as what a change order holds of it. */
const PLACES = [
  'a draft on main',
  'a working copy',
  'an item the change order adds',
] as const
type Place = (typeof PLACES)[number]

/** An item somebody may edit now, and a change order that releases it. */
interface Editable {
  itemId: string
  masterId: string
  /** The branch the item is a working copy of; none on main. */
  branchId: string | undefined
  lineId: string
  fileId: string
}

describe('an edit and a release at the same moment', () => {
  const concurrent = new ConcurrentTestDatabase(12)
  const app = new Hono()
    .route('/api/v1/files', fileRoutes)
    .route('/api/v1/items', itemRoutes)

  let vaultRoot: string
  let userId: string
  let cookie: string
  let programId: string
  let designId: string
  let mainBranchId: string
  /** What new lines name: another draft, which no change order touches. */
  let component: { id: string }

  beforeAll(async () => {
    concurrent.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'hold-content-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
    const scope = await concurrent.seedScope('hold-content')
    userId = scope.user.id
    programId = scope.programId
    const { sessionToken } = await SessionManager.createSession(userId)
    cookie = `session=${sessionToken}`
    await workIn(scope.designId)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  // --------------------------------------------------------------------------
  // Items to edit, and orders that release them
  // --------------------------------------------------------------------------

  async function workIn(design: string): Promise<void> {
    designId = design
    mainBranchId = (await BranchService.getMainBranch(design))!.id
    component = await part('Component')
  }

  /** A design in which nothing is released yet. */
  async function startAnew(): Promise<void> {
    const { id } = await DesignService.create(
      {
        programId,
        name: 'Hold content, next round',
        code: `HC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        designType: 'Engineering',
      },
      userId,
    )
    concurrent.trackDesign(id)
    await workIn(id)
  }

  /** A part on main: a draft, or at the revision given. */
  async function part(name: string, revision?: string) {
    const created = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        ...(revision ? { revision } : {}),
        name,
        partType: 'Manufacture',
      },
      userId,
    )
    const row = { id: created.id!, masterId: created.masterId! }
    await concurrent.db
      .insert(branchItems)
      .values({
        branchId: mainBranchId,
        itemMasterId: row.masterId,
        currentItemId: row.id,
        baseItemId: row.id,
        changeType: null,
      })
      .onConflictDoNothing()
    return row
  }

  async function order(name: string) {
    const created = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name },
      [designId],
      userId,
    )
    const [link] = await concurrent.db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, created.id!))
    return { id: created.id!, branchId: link!.branchId! }
  }

  const listForRelease = (orderId: string, itemId: string) =>
    ChangeOrderService.addAffectedItem(
      orderId,
      { affectedItemId: itemId, changeAction: 'release' },
      userId,
    )

  const firstSave = (branchId: string, itemId: string, name: string) =>
    CheckoutService.saveChanges(
      { branchId, itemId, changes: { name }, commitMessage: name },
      userId,
    )

  /** An item with a line and a file, which `orderId` is going to release. */
  async function editable(
    place: Place,
    in_: { id: string; branchId: string },
    name: string,
  ): Promise<Editable> {
    const branchId = place === 'a draft on main' ? undefined : in_.branchId
    let item: { id: string; masterId: string }
    if (place === 'an item the change order adds') {
      const added = await ItemService.createOnBranch(
        'Part',
        { itemType: 'Part', designId, name, partType: 'Manufacture' } as Part,
        in_.branchId,
        `Add ${name}`,
        userId,
      )
      item = { id: added.item.id!, masterId: added.item.masterId! }
    } else {
      item = await part(name, place === 'a draft on main' ? undefined : 'A')
    }
    if (branchId) {
      await CheckoutService.checkout(
        { branchId, itemMasterId: item.masterId },
        userId,
      )
    } else {
      await listForRelease(in_.id, item.id)
    }
    if (place === 'a working copy') {
      item = (await firstSave(in_.branchId, item.id, `${name}, begun`)).item
    }
    const itemId = item.id
    const line = await ItemService.addRelationship(
      itemId,
      (await part(`Nested in ${name}`)).id,
      'BOM',
      userId,
      { quantity: '1' },
    )
    const uploaded = await upload({ itemId, branchId }, 'before.txt')
    expect(uploaded.status).toBe(201)
    const { data } = (await uploaded.json()) as {
      data: { files: Array<{ id: string }> }
    }
    return {
      itemId,
      masterId: item.masterId,
      branchId,
      lineId: line.id,
      fileId: data.files[0]!.id,
    }
  }

  const release = (orderId: string) =>
    ChangeOrderMergeService.merge(orderId, userId)

  // --------------------------------------------------------------------------
  // Requests
  // --------------------------------------------------------------------------

  async function send(method: string, path: string, body: unknown) {
    return app.request(`/api/v1${path}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(body instanceof FormData
          ? {}
          : { 'Content-Type': 'application/json' }),
      },
      body: body instanceof FormData ? body : JSON.stringify(body),
    })
  }

  function form(
    fileName: string,
    fields: Record<string, string> = {},
    type = 'text/plain',
  ) {
    const data = new FormData()
    data.append('file', new File([fileName], fileName, { type }))
    for (const [key, value] of Object.entries(fields)) data.append(key, value)
    return data
  }

  const upload = (
    at: Pick<Editable, 'itemId' | 'branchId'>,
    fileName: string,
    fields: Record<string, string> = {},
    type?: string,
  ) =>
    send(
      'POST',
      `/items/${at.itemId}/files/upload`,
      form(
        fileName,
        { ...fields, ...(at.branchId ? { branchId: at.branchId } : {}) },
        type,
      ),
    )

  /** An answer of the API as a service gives it: a value, or an error. */
  async function answered(response: Response): Promise<void> {
    if (response.ok) return
    const { error } = (await response.json()) as {
      error: { code: AppError['code']; message: string }
    }
    if (response.status === 409) throw new ConflictError(error.message)
    // A refusal that is none, a 500, is told apart by whoever asks
    if (response.status < 500) throw new AppError(error.code, error.message)
    throw new Error(error.message)
  }

  // --------------------------------------------------------------------------
  // What a version says
  // --------------------------------------------------------------------------

  /** The fields, lines and files of one version, as a reader finds them. */
  async function contentOf(itemId: string) {
    const [row] = await concurrent.db
      .select({
        name: items.name,
        revision: items.revision,
        isDeleted: items.isDeleted,
        atTheTop: items.inDesignStructure,
      })
      .from(items)
      .where(eq(items.id, itemId))
    const lines = await concurrent.db
      .select({
        targetId: itemRelationships.targetId,
        quantity: itemRelationships.quantity,
      })
      .from(itemRelationships)
      .where(eq(itemRelationships.sourceId, itemId))
      .orderBy(itemRelationships.targetId)
    const files = await concurrent.db
      .select({
        name: vaultFiles.originalFileName,
        category: vaultFiles.fileCategory,
        isPrimary: vaultFiles.isPrimaryModel,
        isThumbnail: vaultFiles.isItemThumbnail,
      })
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .orderBy(vaultFiles.originalFileName)
    return { ...row, lines, files }
  }

  /** The version of an item main has now. */
  async function onMain(masterId: string): Promise<string> {
    const [row] = await concurrent.db
      .select({ itemId: branchItems.currentItemId })
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, mainBranchId),
          eq(branchItems.itemMasterId, masterId),
        ),
      )
    return row!.itemId!
  }

  // --------------------------------------------------------------------------

  /** Every way of writing the content of an item. */
  const WAYS: Array<
    [
      what: string,
      write: (at: Editable) => Promise<unknown>,
      /** How often the way asks whether the item may be edited. */
      asks?: number,
    ]
  > = [
    [
      'a field',
      (at) => ItemService.update(at.itemId, { name: 'Late' }, userId),
    ],
    [
      'properties from a CAD file',
      async (at) =>
        answered(
          await send('POST', `/items/${at.itemId}/sync-properties`, {
            properties: { name: 'Late', material: 'Late' },
          }),
        ),
    ],
    [
      'a new line',
      (at) =>
        ItemService.addRelationship(at.itemId, component.id, 'BOM', userId, {
          quantity: '7',
        }),
    ],
    [
      'its lines written anew',
      (at) =>
        ItemRelationshipService.addRelationshipBatch(
          [
            {
              sourceId: at.itemId,
              targetId: component.id,
              relationshipType: 'BOM',
              userId,
              data: { quantity: '7' },
            },
          ],
          { replaceExisting: true },
        ),
    ],
    [
      'a line’s quantity',
      (at) =>
        ItemService.updateRelationship(at.lineId, userId, { quantity: '7' }),
    ],
    [
      'a line taken off',
      (at) => ItemService.removeRelationship(at.lineId, userId),
    ],
    ['an upload', async (at) => answered(await upload(at, 'late.txt'))],
    [
      'a file’s next version',
      async (at) => {
        await FileService.checkOutFile(at.fileId, userId)
        await answered(
          await send('POST', `/files/${at.fileId}/checkin`, form('late.txt')),
        )
      },
    ],
    [
      'a file’s category',
      async (at) =>
        answered(
          await send('PATCH', `/files/${at.fileId}/category`, {
            category: 'analysis',
          }),
        ),
      2,
    ],
    [
      'a file taken off',
      async (at) =>
        answered(await send('DELETE', `/files/${at.fileId}`, undefined)),
    ],
    [
      'its place in the structure',
      (at) =>
        setInDesignStructure(
          {
            designId,
            itemId: at.itemId,
            inDesignStructure: false,
            branchId: at.branchId,
          },
          userId,
        ),
    ],
  ]

  const ON_MAIN: typeof WAYS = [
    ['its deletion', (at) => ItemService.delete(at.itemId, userId)],
    [
      'a save under a checkout on main',
      async (at) => {
        await CheckoutService.checkout(
          { branchId: mainBranchId, itemMasterId: at.masterId },
          userId,
        )
        await firstSave(mainBranchId, at.itemId, 'Late')
      },
    ],
  ]

  describe.each(PLACES)(
    'judged before the release and written after: %s',
    (place) => {
      it.each(place === 'a draft on main' ? [...WAYS, ...ON_MAIN] : WAYS)(
        'refuses %s',
        async (_what, write, asks = 1) => {
          const changeOrder = await order('Release')
          const at = await editable(place, changeOrder, 'Edited')

          const judge =
            ItemEditPolicy.requireContentEditable.bind(ItemEditPolicy)
          let released: Awaited<ReturnType<typeof contentOf>> | undefined
          let asked = 0
          vi.spyOn(ItemEditPolicy, 'requireContentEditable').mockImplementation(
            async (...args) => {
              const answer = await judge(...args)
              if (++asked === asks) {
                await release(changeOrder.id)
                released = await contentOf(await onMain(at.masterId))
              }
              return answer
            },
          )

          await expect(write(at)).rejects.toBeInstanceOf(ConflictError)
          expect(released).toBeDefined()
          expect(await contentOf(await onMain(at.masterId))).toEqual(released)
        },
      )
    },
  )

  /**
   * Two writes do not go through the edit gate: a move to another design has
   * rules of its own, and what an import creates is the import's to assemble.
   */
  describe('released between a write’s own check and the write', () => {
    it('refuses the move to another design', async () => {
      const changeOrder = await order('Release')
      const at = await editable('a draft on main', changeOrder, 'Moved')
      const { id: elsewhere } = await DesignService.create(
        {
          programId,
          name: 'Elsewhere',
          code: `HC-${randomUUID().slice(0, 8).toUpperCase()}`,
          designType: 'Library',
        },
        userId,
      )
      concurrent.trackDesign(elsewhere)
      const mainOf = BranchService.getMainBranch.bind(BranchService)
      let released: Awaited<ReturnType<typeof contentOf>> | undefined
      vi.spyOn(BranchService, 'getMainBranch').mockImplementation(
        async (...args) => {
          if (args[0] === elsewhere && !released) {
            await release(changeOrder.id)
            released = await contentOf(await onMain(at.masterId))
          }
          return mainOf(...args)
        },
      )

      await expect(
        DesignTransferService.moveDesign(
          at.itemId,
          elsewhere,
          'detach',
          userId,
        ),
      ).rejects.toBeInstanceOf(ConflictError)

      expect(released).toMatchObject({ revision: 'A' })
      expect(await contentOf(await onMain(at.masterId))).toEqual(released)
      const [row] = await concurrent.db
        .select({ designId: items.designId })
        .from(items)
        .where(eq(items.id, at.itemId))
      expect(row!.designId).toBe(designId)
    })

    it('refuses an edit of an item that was moved to another design meanwhile', async () => {
      const { id: elsewhere } = await DesignService.create(
        {
          programId,
          name: 'Elsewhere',
          code: `HC-${randomUUID().slice(0, 8).toUpperCase()}`,
          designType: 'Library',
        },
        userId,
      )
      concurrent.trackDesign(elsewhere)
      const judge = ItemEditPolicy.requireContentEditable.bind(ItemEditPolicy)
      vi.spyOn(ItemEditPolicy, 'requireContentEditable').mockImplementationOnce(
        async (...args) => {
          const answer = await judge(...args)
          await DesignTransferService.moveDesign(
            component.id,
            elsewhere,
            'refuse',
            userId,
          )
          return answer
        },
      )

      // It would be recorded in the history of the design the item has left
      await expect(
        ItemService.update(component.id, { name: 'Late' }, userId),
      ).rejects.toBeInstanceOf(ConflictError)

      expect(await contentOf(component.id)).toMatchObject({ name: 'Component' })
    })

    /** Import an assembly and its part, with something in between. */
    const importAssembly = (
      branchId: string | undefined,
      between: (assemblyId: string) => Promise<void>,
    ) =>
      ImportService.importParts(
        {
          designId,
          branchId,
          rows: [
            {
              itemNumber: 'HC-ASSY',
              revision: '-',
              name: 'Assembly',
              partType: 'Manufacture',
            },
            {
              itemNumber: 'HC-PART',
              revision: '-',
              name: 'Part',
              partType: 'Manufacture',
            },
          ],
          bomRelationships: [
            {
              parentItemNumber: 'HC-ASSY',
              childItemNumber: 'HC-PART',
              quantity: 2,
            },
          ],
          bypassBranchProtection: false,
          importAsReleased: false,
        },
        userId,
        {
          onProgress: async ({ done }) => {
            if (done !== 2) return
            const [assembly] = await concurrent.db
              .select({ id: items.id })
              .from(items)
              .where(
                and(
                  eq(items.designId, designId),
                  eq(items.itemNumber, 'HC-ASSY'),
                ),
              )
            await between(assembly!.id)
          },
        },
      )

    it.each([
      ['releases', 'on its branch'],
      ['releases', 'on main'],
      ['has under review', 'on its branch'],
    ] as const)(
      'adds no imported line to an assembly a change order %s %s',
      async (what, where) => {
        const changeOrder = await order('Release')
        let assemblyId = ''
        const result = await importAssembly(
          where === 'on main' ? undefined : changeOrder.branchId,
          async (id) => {
            assemblyId = id
            if (where === 'on main') await listForRelease(changeOrder.id, id)
            if (what === 'releases') await release(changeOrder.id)
            else await BranchService.lockBranch(changeOrder.branchId)
          },
        )

        expect(result).toMatchObject({
          successCount: 2,
          relationshipsCreated: 0,
          relationshipsFailed: 1,
        })
        expect((await contentOf(assemblyId)).lines).toEqual([])
      },
    )

    it('assembles what it imported while nobody interferes', async () => {
      for (const branch of ['main', 'its own']) {
        await startAnew()
        const branchId =
          branch === 'main' ? undefined : (await order('Import')).branchId
        const result = await importAssembly(branchId, async () => {})
        expect(result).toMatchObject({
          relationshipsCreated: 1,
          relationshipsFailed: 0,
        })
      }
    })
  })

  describe.each(PLACES)('under way when the release begins: %s', (place) => {
    /** Start a write, stop it at `at`, and let a release begin meanwhile. */
    async function meets(
      at: Editable,
      orderId: string,
      write: (stop: () => Promise<void>) => Promise<unknown>,
    ) {
      let stopped: () => void = () => {}
      const underWay = new Promise<void>((resolve) => (stopped = resolve))
      let goOn: () => void = () => {}
      const mayGoOn = new Promise<void>((resolve) => (goOn = resolve))
      const writing = write(async () => {
        stopped()
        await mayGoOn
      })
      await Promise.race([underWay, writing])

      const releasing = release(orderId).then(async () =>
        contentOf(await onMain(at.masterId)),
      )
      // Long enough for a release that waits for nobody
      await Promise.race([
        releasing,
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ])
      goOn()
      await writing
      return releasing
    }

    it('releases the line', async () => {
      const changeOrder = await order('Release')
      const at = await editable(place, changeOrder, 'Edited')
      const nest = ItemRelationshipService.clearDesignationOfNestedTargets
      const released = await meets(at, changeOrder.id, (stop) => {
        vi.spyOn(
          ItemRelationshipService,
          'clearDesignationOfNestedTargets',
        ).mockImplementationOnce(async (...args) => {
          await stop()
          return nest.apply(ItemRelationshipService, args)
        })
        return ItemService.addRelationship(
          at.itemId,
          component.id,
          'BOM',
          userId,
          { quantity: '7' },
        )
      })

      expect(released.lines.map((line) => line.targetId)).toContain(
        component.id,
      )
      expect(await contentOf(await onMain(at.masterId))).toEqual(released)
    })

    it('releases the file', async () => {
      const changeOrder = await order('Release')
      const at = await editable(place, changeOrder, 'Edited')
      const released = await meets(at, changeOrder.id, async (stop) => {
        const clear = Reflect.get(FileService, 'clearItemThumbnailFlag') as (
          ...args: Array<unknown>
        ) => Promise<void>
        vi.spyOn(
          FileService as unknown as { clearItemThumbnailFlag: typeof clear },
          'clearItemThumbnailFlag',
        ).mockImplementationOnce(async (...args) => {
          await clear.apply(FileService, args)
          await stop()
        })
        return answered(
          await upload(
            at,
            'late.png',
            { file_isThumbnail: 'true' },
            'image/png',
          ),
        )
      })

      expect(released.files.map((file) => file.name)).toContain('late.png')
      expect(await contentOf(await onMain(at.masterId))).toEqual(released)
    })
  })

  // --------------------------------------------------------------------------

  describe('a change order that opens the item meanwhile', () => {
    function signal(): [Promise<void>, () => void] {
      let give: () => void = () => {}
      const given = new Promise<void>((resolve) => (give = resolve))
      return [given, () => give()]
    }

    async function openedOn(orderBranchId: string, masterId: string) {
      const { currentItemId } = await CheckoutService.checkout(
        { branchId: orderBranchId, itemMasterId: masterId },
        userId,
      )
      return contentOf(currentItemId!)
    }

    it.each([...WAYS, ...ON_MAIN])(
      'refuses %s, judged before and written after',
      async (_what, write, asks = 1) => {
        const changeOrder = await order('Revision')
        const at = await editable('a draft on main', changeOrder, 'Edited')
        const before = await contentOf(at.itemId)

        const judge = ItemEditPolicy.requireContentEditable.bind(ItemEditPolicy)
        let asked = 0
        vi.spyOn(ItemEditPolicy, 'requireContentEditable').mockImplementation(
          async (...args) => {
            const answer = await judge(...args)
            if (++asked === asks) {
              await openedOn(changeOrder.branchId, at.masterId)
            }
            return answer
          },
        )

        await expect(write(at)).rejects.toBeInstanceOf(AppError)
        expect(await contentOf(at.itemId)).toEqual(before)
      },
    )

    it.each([WAYS[0]!, WAYS[2]!, ON_MAIN[1]!])(
      'takes %s along that was under way',
      async (_what, write) => {
        const changeOrder = await order('Revision')
        const at = await editable('a draft on main', changeOrder, 'Edited')
        const [underWay, stopped] = signal()
        const [mayGoOn, goOn] = signal()
        const commit = CommitService.create.bind(CommitService)
        vi.spyOn(CommitService, 'create').mockImplementationOnce(
          async (...args) => {
            stopped()
            await mayGoOn
            return commit(...args)
          },
        )

        const writing = write(at)
        await underWay
        const opening = openedOn(changeOrder.branchId, at.masterId)
        // Long enough for a checkout that waits for nobody
        await Promise.race([
          opening,
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ])
        goOn()
        await writing

        const { name, lines } = await contentOf(at.itemId)
        expect(name === 'Late' || lines.length === 2).toBe(true)
        expect(await opening).toMatchObject({ name, lines })
      },
    )

    /** Open an item while somebody else is in the middle of renaming it. */
    async function openedWhileRenamed(item: { id: string; masterId: string }) {
      const changeOrder = await order('Revision')
      return concurrent.overtakenBy(
        (tx) =>
          tx.update(items).set({ name: 'Late' }).where(eq(items.id, item.id)),
        () => openedOn(changeOrder.branchId, item.masterId),
      )
    }

    // An item from another system keeps the revision it had there
    it.each([undefined, 'A'])(
      'waits for the edit of a draft at revision %s',
      async (revision) => {
        expect(
          await openedWhileRenamed(await part('Edited', revision)),
        ).toMatchObject({ status: 'fulfilled', value: { name: 'Late' } })
      },
    )

    // Two orders that open the same released items, each in an order of its
    // own, would wait for each other
    it('does not wait for a released item, which nobody edits', async () => {
      const released = await part('Edited', 'A')
      const { releaseState } =
        await LifecycleService.resolveActionStates('Part')
      await concurrent.db
        .update(items)
        .set({ state: releaseState! })
        .where(eq(items.id, released.id))

      expect(await openedWhileRenamed(released)).toMatchObject({
        status: 'fulfilled',
        value: { name: 'Edited' },
      })
    })

    it('leaves an item no change order controls to main', async () => {
      const issue = await ItemService.create<Issue>(
        'Issue',
        { itemType: 'Issue', designId, name: 'Rattles' },
        userId,
      )
      const changeOrder = await order('Revision')
      const at = { branchId: changeOrder.branchId, itemId: issue.id! }
      await CheckoutService.checkout(
        { branchId: at.branchId, itemMasterId: issue.masterId! },
        userId,
      )
      await firstSave(at.branchId, at.itemId, 'On the order')

      await ItemService.update(at.itemId, { name: 'On main' }, userId)
      expect(await contentOf(at.itemId)).toMatchObject({ name: 'On main' })
    })

    it('leaves a line that names the item alone', async () => {
      const changeOrder = await order('Revision')
      const at = await editable('a draft on main', changeOrder, 'Edited')
      await openedOn(changeOrder.branchId, at.masterId)

      await ItemService.addRelationship(
        component.id,
        at.itemId,
        'BOM',
        userId,
        { quantity: '1' },
      )

      expect((await contentOf(component.id)).lines).toHaveLength(1)
    })
  })

  // --------------------------------------------------------------------------

  describe('what a release reads, it reads as it releases', () => {
    /** Two released parts; the first is edited on the order's branch. */
    async function begun() {
      const changeOrder = await order('Release')
      const edited = await part('Edited', 'A')
      const other = await part('Other', 'A')
      for (const item of [edited, other]) {
        await checkOutShared(changeOrder.branchId, item, userId)
      }
      return { changeOrder, edited, other }
    }

    it('releases an item whose first save came after the release began', async () => {
      const { changeOrder, edited, other } = await begun()
      await firstSave(changeOrder.branchId, edited.id, 'Edited, new')
      const merge = vi.spyOn(ChangeOrderMergeService, 'mergeBranchToMain')
      const ask = LifecycleService.resolveActionStates.bind(LifecycleService)
      let saved = false
      vi.spyOn(LifecycleService, 'resolveActionStates').mockImplementation(
        async (itemType) => {
          if (!saved && merge.mock.calls.length > 0) {
            saved = true
            await firstSave(changeOrder.branchId, other.id, 'Other, new')
          }
          return ask(itemType)
        },
      )

      await release(changeOrder.id)

      expect(saved).toBe(true)
      expect(await contentOf(await onMain(edited.masterId))).toMatchObject({
        name: 'Edited, new',
        revision: 'B',
      })
      expect(await contentOf(await onMain(other.masterId))).toMatchObject({
        name: 'Other, new',
        revision: 'B',
      })
    })

    it('releases a branch whose first save came after it was found empty', async () => {
      const { changeOrder, other } = await begun()
      const validate = ChangeOrderMergeService.validateMerge.bind(
        ChangeOrderMergeService,
      )
      let saved = false
      vi.spyOn(ChangeOrderMergeService, 'validateMerge').mockImplementation(
        async (branchId) => {
          const answer = await validate(branchId)
          if (!saved) {
            saved = true
            expect(answer.canMerge).toBe(false)
            await firstSave(changeOrder.branchId, other.id, 'Other, new')
          }
          return answer
        },
      )

      await release(changeOrder.id)

      expect(saved).toBe(true)
      expect(await contentOf(await onMain(other.masterId))).toMatchObject({
        name: 'Other, new',
        revision: 'B',
      })
    })

    it('releases nothing when what it is given last is not on its list', async () => {
      const { changeOrder, edited, other } = await begun()
      await firstSave(changeOrder.branchId, edited.id, 'Edited, new')
      await concurrent.db
        .delete(changeOrderAffectedItems)
        .where(
          and(
            eq(changeOrderAffectedItems.changeOrderId, changeOrder.id),
            eq(changeOrderAffectedItems.affectedItemMasterId, other.masterId),
          ),
        )
      const validate = ChangeOrderMergeService.validateMerge.bind(
        ChangeOrderMergeService,
      )
      vi.spyOn(ChangeOrderMergeService, 'validateMerge').mockImplementation(
        async (branchId) => {
          const answer = await validate(branchId)
          await firstSave(changeOrder.branchId, other.id, 'Other, new')
          return answer
        },
      )

      await expect(release(changeOrder.id)).rejects.toBeInstanceOf(
        ValidationError,
      )

      for (const { id, masterId } of [edited, other]) {
        expect(await onMain(masterId)).toBe(id)
      }
    })
  })

  it('records what became of an item without holding its branch first', async () => {
    const { id: itemId } = await part('Edited')
    let recording: Promise<unknown> = Promise.resolve()

    await concurrent.db.transaction(async (tx) => {
      await holdInOrder(tx, { revising: [itemId] })
      recording = CommitService.create(
        {
          branchId: mainBranchId,
          message: 'Edited',
          itemChanges: [{ itemId, changeType: 'modified' }],
        },
        userId,
      )
      // Long enough for it to take what it can
      await Promise.race([
        recording,
        new Promise((resolve) => setTimeout(resolve, 500)),
      ])
      // Free, or the two would wait for each other
      await tx.execute(sql`set local lock_timeout = '1s'`)
      await holdInOrder(tx, { branches: [mainBranchId] })
    })

    await expect(recording).resolves.toMatchObject({ branchId: mainBranchId })
  })

  // --------------------------------------------------------------------------

  describe('left to chance', () => {
    const ROUNDS = 6

    const after = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms))

    /**
     * How a write ended: accepted, or refused with a reason. An error of the
     * database is neither, and fails the test.
     */
    async function settle(write: Promise<unknown>): Promise<boolean> {
      try {
        await write
        return true
      } catch (error) {
        if (error instanceof AppError) return false
        throw error
      }
    }

    it.each(PLACES)(
      'releases every write it accepts, and nothing after: %s',
      async (place) => {
        for (let round = 0; round < ROUNDS; round++) {
          await startAnew()
          const changeOrder = await order(`Round ${round}`)
          const children = await Promise.all(
            Array.from({ length: 8 }, (_, n) => part(`Child ${round}.${n}`)),
          )
          const edited = await Promise.all(
            [0, 1, 2].map((n) =>
              editable(place, changeOrder, `Edited ${round}.${n}`),
            ),
          )
          const [saved, structured, documented] = edited

          const releasing = release(changeOrder.id).then(() =>
            Promise.all(
              edited.map(async ({ masterId }) =>
                contentOf(await onMain(masterId)),
              ),
            ),
          )
          const writes: Array<Promise<boolean>> = []
          for (let n = 0; n < 8; n++) {
            writes.push(
              after(n * 20).then(() =>
                settle(
                  ItemService.update(
                    saved!.itemId,
                    { name: `Save ${n}` },
                    userId,
                  ),
                ),
              ),
              after(n * 20).then(() =>
                settle(
                  ItemService.addRelationship(
                    structured!.itemId,
                    children[n]!.id,
                    'BOM',
                    userId,
                    { quantity: '1' },
                  ),
                ),
              ),
              after(n * 20).then(async () =>
                settle(answered(await upload(documented!, `late-${n}.txt`))),
              ),
            )
          }
          const accepted = await Promise.all(writes)
          const released = await releasing

          const kinds = [0, 1, 2].map((kind) =>
            accepted.flatMap((ok, i) => (ok && i % 3 === kind ? [i] : [])),
          )
          expect(released[1]!.lines).toHaveLength(1 + kinds[1]!.length)
          expect(released[2]!.files).toHaveLength(1 + kinds[2]!.length)
          const lastSave = kinds[0]!.length > 0
          expect(released[0]!.name!.startsWith('Save')).toBe(lastSave)
          for (const [i, { masterId }] of edited.entries()) {
            expect(await contentOf(await onMain(masterId))).toEqual(released[i])
          }
        }
      },
      60_000,
    )

    it('releases every first save it accepts', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        await startAnew()
        const changeOrder = await order(`Round ${round}`)
        await editable('a working copy', changeOrder, `Begun ${round}`)
        const others = await Promise.all(
          [0, 1, 2, 3].map((n) => part(`First save ${round}.${n}`, 'A')),
        )
        for (const item of others) {
          await checkOutShared(changeOrder.branchId, item, userId)
        }

        const [, accepted] = await Promise.all([
          release(changeOrder.id),
          Promise.all(
            others.map((other, n) =>
              after(n * 25).then(() =>
                settle(firstSave(changeOrder.branchId, other.id, 'Saved')),
              ),
            ),
          ),
        ])

        for (const [n, { masterId }] of others.entries()) {
          const { name, revision } = await contentOf(await onMain(masterId))
          expect({ saved: name === 'Saved', revision }).toEqual({
            saved: accepted[n],
            revision: accepted[n] ? 'B' : 'A',
          })
        }
      }
    }, 60_000)

    it('releases several change orders of one design at once', async () => {
      for (let round = 0; round < 3; round++) {
        await startAnew()
        const edited: Array<{ orderId: string; at: Editable }> = []
        for (let n = 0; n < 6; n++) {
          const changeOrder = await order(`Round ${round}.${n}`)
          edited.push({
            orderId: changeOrder.id,
            at: await editable(
              'a working copy',
              changeOrder,
              `Of ${round}.${n}`,
            ),
          })
        }

        await Promise.all(edited.map(({ orderId }) => release(orderId)))

        for (const { at } of edited) {
          expect(await contentOf(await onMain(at.masterId))).toMatchObject({
            name: expect.stringContaining(', begun'),
            revision: 'B',
          })
        }
        const archived = await concurrent.db
          .select({ id: branches.id })
          .from(branches)
          .where(
            and(eq(branches.designId, designId), eq(branches.isArchived, true)),
          )
        expect(archived).toHaveLength(6)
      }
    }, 90_000)
  })
})
