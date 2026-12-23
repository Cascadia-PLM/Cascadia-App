// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: everything around items
 *
 * The rule and the reasons are in `pool-exhaustion.race.test.ts` beside this
 * file: code that holds a database connection never waits for a second one.
 *
 * Here: programs and designs, files, jobs, the event log, and the two routes
 * whose handlers do inside a transaction what services do elsewhere. The
 * routes go through the real app with a real session, because half of what a
 * route asks the database — who is this, may they — is asked by the wrapper
 * around the handler.
 *
 * Run: npx vitest run cascadia-api/src/db/pool-exhaustion.platform.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { eq, inArray, max } from 'drizzle-orm'
import type { Task } from '@cascadia/commons/items/types/task'
import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import type { DesignReleasedPayload } from '@/events'
import {
  createAssembly,
  createDesign,
  createPart,
  unique,
} from '@/__tests__/fixtures/pool-scenarios'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  series,
  transactionBesideReader,
} from '@/__tests__/helpers/small-pool'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { domainEvents, eventConsumers, jobs, programs } from '@/db/schema'
import {
  DESIGN_CREATED,
  DESIGN_RELEASED,
  drainEventConsumer,
  ensureDomainEventSequencing,
  publishDomainEvent,
} from '@/events'
import {
  ExtensionRegistry,
  asDomainEventConsumer,
  defineExtension,
} from '@/extensions'
import { disabledExtensionIds } from '@/extensions/enablement'
import { createSupersededWatermarkExtension } from '@/extensions/core/superseded-watermarks'
import { ItemService } from '@/items/services/ItemService'
import { JobService } from '@/jobs'
import { RabbitMQClient } from '@/jobs/rabbitmq/client'
import { LifecycleInstanceService } from '@/lifecycles/LifecycleInstanceService'
import designsRoutes from '@/server/routes/designs'
import programsRoutes from '@/server/routes/programs'
import { DesignService } from '@/services/DesignService'
import { DesignTransferService } from '@/services/DesignTransferService'
import { ProgramService } from '@/services/ProgramService'
import { FileService } from '@/vault/services/FileService'
import { FileStructureService } from '@/vault/services/FileStructureService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'

// Import to register item types and job types
import '@/items/registerItemTypes.server'
import '@/jobs/definitions/register'

const pool = new SmallPoolDatabase()
const app = new Hono()
  .route('/api/v1/designs', designsRoutes)
  .route('/api/v1/programs', programsRoutes)

let vaultRoot: string
/** What the harness does not know how to delete. */
const eventIds: Array<string> = []
const consumerIds: Array<string> = []

beforeAll(async () => {
  vaultRoot = await mkdtemp(join(tmpdir(), 'pool-exhaustion-'))
})

afterAll(async () => {
  await rm(vaultRoot, { recursive: true, force: true })
})

beforeEach(() => {
  permissionService.clearCache()
  vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
    new LocalFileStorage(vaultRoot),
  )
  // `submit` connects before it writes the row, and no broker runs in CI.
  vi.spyOn(RabbitMQClient, 'connect').mockResolvedValue(undefined)
  vi.spyOn(RabbitMQClient, 'publish').mockResolvedValue(undefined)
})

/** A request the app must accept, sent as the given user. */
async function requester(userId: string) {
  const { sessionToken } = await SessionManager.createSession(userId)
  return async (method: string, path: string, body: unknown) => {
    const response = await app.request(`/api/v1${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionToken}`,
        Origin: 'http://localhost',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const answer = (await response.json()) as {
      data?: Record<string, { id: string }>
    }
    if (!response.ok) {
      throw new Error(`${response.status} ${JSON.stringify(answer)}`)
    }
    return answer.data ?? {}
  }
}

async function administrator(): Promise<string> {
  const { user } = await insertTestUserWithRole(pool.db, 'Administrator')
  pool.trackUser(user.id)
  return user.id
}

async function upload(scope: SeededScope, itemId: string, name: string) {
  const body = `${name} ${randomUUID()}`
  return FileService.uploadFile({
    itemId,
    file: Buffer.from(body),
    metadata: {
      originalFileName: name,
      mimeType: 'application/octet-stream',
      size: body.length,
    },
    uploadedBy: scope.user.id,
  })
}

/** An item of its own for each caller, carrying one file. */
async function storedFile(scope: SeededScope, name = 'drawing.pdf') {
  const part = await createPart(scope)
  return { part, file: await upload(scope, part.id, name) }
}

describePoolScenarios(pool, [
  {
    operation: 'creating a program',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from({ length: callers }, () => async () => {
          const program = await ProgramService.create(
            { name: 'Program', code: `PXP-${unique()}` },
            scope.user.id,
          )
          pool.trackProgram(program.id)
        }),
      ),
  },
  {
    operation: 'changing a program',
    arrange: async (scope, callers) => {
      const programIds = await series(callers, () => createProgram(scope))
      return programIds.map(
        (id) => () =>
          ProgramService.update(id, { name: 'Renamed' }, scope.user.id),
      )
    },
  },
  {
    operation: 'creating a program that protects only what is released',
    arrange: async (_scope, callers) => {
      const send = await requester(await administrator())
      return Array.from({ length: callers }, () => async () => {
        const { program } = await send('POST', '/programs', {
          name: 'Program',
          code: `PXP-${unique()}`,
          settings: { branchProtectionScope: 'released-items' },
        })
        pool.trackProgram(program!.id)
      })
    },
  },
  {
    operation: 'changing what a program protects',
    arrange: async (scope, callers) => {
      const programIds = await series(callers, () => createProgram(scope))
      const send = await requester(await administrator())
      return programIds.map(
        (id) => () =>
          send('PUT', `/programs/${id}`, {
            settings: { branchProtectionScope: 'released-items' },
          }),
      )
    },
    expectStored: async (scope, callers) => {
      const stored = await pool.db
        .select({ settings: programs.settings })
        .from(programs)
        .where(eq(programs.createdBy, scope.user.id))
      expect(
        stored.filter(
          (row) => row.settings?.branchProtectionScope === 'released-items',
        ),
      ).toHaveLength(callers)
    },
  },
  {
    operation: 'adding a member to a program',
    arrange: async (scope, callers) => {
      const programIds = await series(callers, () => createProgram(scope))
      const { user } = await insertTestUserWithRole(pool.db, 'User')
      pool.trackUser(user.id)
      return programIds.map(
        (id) => () =>
          ProgramService.addMember(id, user.id, 'engineer', scope.user.id),
      )
    },
  },
  {
    operation: 'creating a design',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from({ length: callers }, () => () => createDesign(pool, scope)),
      ),
  },
  {
    operation: 'creating a design while an extension takes part in the write',
    arrange: (scope, callers) => {
      defineExtension({
        id: 'test.pool-exhaustion.takes-part',
        on: DESIGN_CREATED,
        phase: 'in-transaction',
        handler: () => Promise.resolve(),
      })
      return Promise.resolve(
        Array.from({ length: callers }, () => () => createDesign(pool, scope)),
      )
    },
  },
  {
    operation: 'changing a design',
    arrange: async (scope, callers) => {
      const designIds = await series(callers, () => createDesign(pool, scope))
      return designIds.map(
        (id) => () =>
          DesignService.update(id, { name: 'Renamed' }, scope.user.id),
      )
    },
  },
  {
    operation: 'moving an item to another design',
    arrange: async (scope, callers) => {
      const targetId = await createDesign(pool, scope)
      const parts = await series(callers, () => createPart(scope))
      return parts.map(
        (part) => () =>
          DesignTransferService.moveDesign(
            part.id,
            targetId,
            'refuse',
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'pulling a referenced assembly into a design',
    arrange: async (scope, callers) => {
      const { parent, child } = await createAssembly(scope)
      const targets = await series(callers, () => createDesign(pool, scope))
      const send = await requester(await administrator())
      return targets.map(
        (designId) => () =>
          send('POST', `/designs/${designId}/cross-references`, {
            itemIds: [parent.id, child.id],
          }),
      )
    },
  },
  {
    operation: 'moving a task to its next state',
    arrange: async (scope, callers) => {
      const tasks = await series(callers, () =>
        ItemService.create<Task>(
          'Task',
          {
            itemType: 'Task',
            name: `Task ${unique()}`,
            title: 'Task',
            programId: scope.programId,
          } as unknown as Task,
          scope.user.id,
        ),
      )
      const { transitions } =
        await LifecycleInstanceService.getAvailableFreeTransitions(
          tasks[0]!.id!,
        )
      const next = transitions[0]
      if (!next) throw new Error('a new task has nowhere to go')
      return tasks.map(
        (task) => () =>
          LifecycleInstanceService.transitionFreeItem(
            task.id!,
            next.toStateId,
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'uploading a file',
    arrange: async (scope, callers) => {
      const parts = await series(callers, () => createPart(scope))
      return parts.map((part) => () => upload(scope, part.id, 'drawing.pdf'))
    },
  },
  {
    operation: 'checking a file in',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { file } = await storedFile(scope)
        await FileService.checkOutFile(file.id, scope.user.id)
        return () =>
          FileService.checkInFile(
            file.id,
            scope.user.id,
            Buffer.from(randomUUID()),
          )
      }),
  },
  {
    operation: 'deleting and restoring a file',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { file } = await storedFile(scope)
        return async () => {
          await FileService.deleteFile(file.id, scope.user.id)
          await FileService.restoreFile(file.id, scope.user.id)
        }
      }),
  },
  {
    operation: 'copying the files of an item',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { part } = await storedFile(scope)
        const target = await createPart(scope)
        return async () => {
          const copied = await FileService.copyFilesToItem({
            sourceItemId: part.id,
            targetItemId: target.id,
            visibleOn: 'every-branch',
          })
          expect(copied).toBe(1)
        }
      }),
  },
  {
    operation: 'recording what a CAD file refers to',
    arrange: async (scope, callers) => {
      const { file: referenced } = await storedFile(scope, '10271.dwg')
      return series(callers, async () => {
        const { file } = await storedFile(scope, '10272.dwg')
        return () =>
          FileStructureService.putStructure({
            fileId: file.id,
            snapshot: {
              schemaVersion: 2,
              cadSystem: 'BricsCAD V27.1',
              generator: 'cascadia-bricscad-connector/1.5.15',
              rows: [
                {
                  rowKey: 'r1',
                  parentRowKey: null,
                  class: 'external',
                  name: '10271',
                  label: '10271',
                  quantity: 1,
                  occurrencePaths: [['499']],
                },
              ],
              references: [
                {
                  path: '10271.dwg',
                  fileName: '10271.dwg',
                  occurrencePaths: [['499']],
                  fileId: referenced.id,
                },
              ],
            },
            userId: scope.user.id,
          })
      })
    },
  },
  {
    operation: 'submitting a job',
    arrange: async (scope, callers) => {
      const parts = await series(callers, () => createPart(scope))
      return parts.map(
        (part) => () => submitWatermark(scope, part.id, randomUUID()),
      )
    },
    expectStored: async (scope, callers) => {
      expect(await jobsOf(scope)).toHaveLength(callers)
    },
  },
  {
    operation: 'submitting a job in answer to a release',
    arrange: async (scope, callers) => {
      const { part } = await storedFile(scope)
      await ensureDomainEventSequencing(pool.db)
      const [head] = await pool.db
        .select({ seq: max(domainEvents.seq) })
        .from(domainEvents)
      const consumers = await series(callers, async () => {
        const id = `test.pool-exhaustion.${randomUUID()}`
        consumerIds.push(id)
        await pool.db
          .insert(eventConsumers)
          .values({ id, lastSeq: head?.seq ?? 0 })
        // The shipped extension, with the submission it ships with.
        return asDomainEventConsumer({
          ...createSupersededWatermarkExtension(),
          id,
        })
      })
      await publishRelease(scope, part.id)
      return consumers.map((consumer) => () => drainEventConsumer(consumer))
    },
    expectStored: async (scope) => {
      // One event, one revision: every consumer asks for the same stamp.
      expect(await jobsOf(scope)).toHaveLength(1)
      const cursors = await pool.db
        .select({ failureCount: eventConsumers.failureCount })
        .from(eventConsumers)
        .where(inArray(eventConsumers.id, consumerIds))
      expect(cursors.every((cursor) => cursor.failureCount === 0)).toBe(true)
    },
  },
])

// Which extensions are switched off is read again every few seconds, by one
// caller for all who arrive meanwhile. A guard asks before any transaction is
// open, an extension that takes part in the write asks inside it.
it('a transaction does not wait for a setting somebody else is reading', async () => {
  const scope = await pool.seedScope('shared-read')
  defineExtension({
    id: 'test.pool-exhaustion.takes-part',
    on: DESIGN_CREATED,
    phase: 'in-transaction',
    handler: () => Promise.resolve(),
  })

  await transactionBesideReader(
    pool,
    () => disabledExtensionIds(),
    async (tx) => {
      const event = await publishDomainEvent(tx, DESIGN_CREATED, {
        actorId: scope.user.id,
        subject: { id: scope.designId },
        context: { designId: scope.designId },
        payload: {
          designId: scope.designId,
          name: 'Design',
          code: 'PXD',
          designType: 'Engineering',
          programId: scope.programId,
          parentDesignId: null,
          cloneSourceDesignId: null,
          mainBranchId: null,
          initialCommitId: null,
        },
      })
      eventIds.push(event.id)
    },
  )
})

// After the scenarios' own hooks, so it runs ahead of the harness's cleanup.
afterEach(async () => {
  vi.restoreAllMocks()
  ExtensionRegistry.clear()
  if (eventIds.length > 0) {
    await pool.db
      .delete(domainEvents)
      .where(inArray(domainEvents.id, eventIds.splice(0)))
  }
  if (consumerIds.length > 0) {
    await pool.db
      .delete(eventConsumers)
      .where(inArray(eventConsumers.id, consumerIds.splice(0)))
  }
})

async function createProgram(scope: SeededScope): Promise<string> {
  const program = await ProgramService.create(
    { name: 'Program', code: `PXP-${unique()}` },
    scope.user.id,
  )
  pool.trackProgram(program.id)
  return program.id
}

function submitWatermark(
  scope: SeededScope,
  itemId: string,
  dedupeKey: string,
) {
  return JobService.submit(
    'document.watermark.apply',
    {
      fileIds: [randomUUID()],
      text: 'SUPERSEDED',
      subtext: null,
      position: 'diagonal',
      color: '#dc2626',
      opacity: 0.25,
      reason: 'test',
      userId: scope.user.id,
      requireEditable: false,
    },
    scope.user.id,
    { itemId, dedupeKey },
  )
}

const jobsOf = (scope: SeededScope) =>
  pool.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.createdBy, scope.user.id))

/** The fact a release leaves behind: this revision was replaced. */
async function publishRelease(scope: SeededScope, previousItemId: string) {
  const payload: DesignReleasedPayload = {
    changeOrderId: randomUUID(),
    changeOrderLabel: 'ECO-000042 (Engineering Change Order)',
    designId: scope.designId,
    branchId: null,
    targetBranchId: randomUUID(),
    mergeCommitId: randomUUID(),
    revisionsAssigned: { 'PN-1': 'B' },
    items: [
      {
        itemId: randomUUID(),
        previousItemId,
        masterId: randomUUID(),
        itemNumber: 'PN-1',
        name: 'Part 1',
        itemType: 'Part',
        previousRevision: 'A',
        newRevision: 'B',
        changeType: 'modified',
        action: null,
      },
    ],
  }
  const event = await pool.db.transaction((tx) =>
    publishDomainEvent(tx, DESIGN_RELEASED, {
      actorId: scope.user.id,
      subject: { id: scope.designId },
      context: { designId: scope.designId },
      correlationId: payload.changeOrderId,
      payload,
    }),
  )
  eventIds.push(event.id)
}
