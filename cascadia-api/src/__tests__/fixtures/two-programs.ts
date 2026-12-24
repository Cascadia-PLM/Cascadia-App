// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Two programs and the three people a program-boundary test needs: the owner
 * of "home", an outsider who is at home in "away" only, and somebody who is a
 * member of both. All three hold the same role, one without cross-program
 * authority, so membership is the only thing that can tell them apart.
 */

import { randomUUID } from 'node:crypto'
import { insertTestUserWithRole } from './users'
import type { Hono } from 'hono'
import type { TestUser } from './users'
import type { TestDatabase } from '@/__tests__/helpers/db'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { takeFirst } from '@/db/take-first'
import { vaultFiles } from '@/db/schema'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'

export interface TwoPrograms {
  owner: TestUser
  outsider: TestUser
  both: TestUser
  home: { programId: string; designId: string }
  away: { programId: string; designId: string }
}

export async function seedTwoPrograms(
  testDb: TestDatabase,
  designExtras: Partial<Parameters<typeof DesignService.create>[0]> = {},
): Promise<TwoPrograms> {
  permissionService.clearCache()
  const person = async () =>
    (await insertTestUserWithRole(testDb.db, 'Power User')).user
  const owner = await person()
  const outsider = await person()
  const both = await person()

  const programOf = async (label: string, user: TestUser) => {
    const code = `${label.toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`
    const program = await ProgramService.create({ name: label, code }, user.id)
    const design = await DesignService.create(
      {
        programId: program.id,
        name: `${label} design`,
        code: `${code}-D`,
        designType: 'Engineering',
        ...designExtras,
      },
      user.id,
    )
    await ProgramService.addMember(program.id, both.id, 'lead', user.id)
    return { programId: program.id, designId: design.id }
  }

  return {
    owner,
    outsider,
    both,
    home: await programOf('home', owner),
    away: await programOf('away', outsider),
  }
}

/** An item of any type, made by the service that makes them all. */
export async function makeItem(
  itemType: string,
  data: Record<string, unknown>,
  userId: string,
): Promise<PersistedItem> {
  return ItemService.create<PersistedItem>(
    itemType,
    {
      itemType,
      revision: '-',
      name: `A ${itemType}`,
      ...(itemType === 'Part' && { partType: 'Manufacture' }),
      ...data,
    } as unknown as PersistedItem,
    userId,
  )
}

/** A file attached to an item: its row, without content. */
export async function attachFile(
  testDb: TestDatabase,
  itemId: string,
  userId: string,
): Promise<string> {
  const file = takeFirst(
    await testDb.db
      .insert(vaultFiles)
      .values({
        itemId,
        fileName: 'file.pdf',
        originalFileName: 'file.pdf',
        fileSize: 1,
        mimeType: 'application/pdf',
        fileHash: randomUUID().replace(/-/g, ''),
        storagePath: `vault/${randomUUID()}/file.pdf`,
        uploadedBy: userId,
      })
      .returning(),
  )
  return file.id
}

export interface Answer<T = Record<string, unknown>> {
  status: number
  data: T
}

/** Sends requests to `app` as one person or key: `as(user)('GET', path)`. */
export function requestsTo(app: Hono) {
  const cookies = new Map<string, string>()
  const credentialOf = async (
    caller: TestUser | { apiKey: string },
  ): Promise<Record<string, string>> => {
    if ('apiKey' in caller) return { Authorization: `Bearer ${caller.apiKey}` }
    let cookie = cookies.get(caller.id)
    if (!cookie) {
      const { sessionToken } = await SessionManager.createSession(caller.id)
      cookie = `session=${sessionToken}`
      cookies.set(caller.id, cookie)
    }
    return { Cookie: cookie }
  }

  return (caller: TestUser | { apiKey: string }) =>
    async <T = Record<string, unknown>>(
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer<T>> => {
      const response = await app.request(path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost',
          ...(await credentialOf(caller)),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const answer = (await response.json()) as { data?: T }
      return { status: response.status, data: answer.data as T }
    }
}
