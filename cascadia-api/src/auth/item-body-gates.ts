// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a person may name in the body of an item.
 *
 * Several item types carry the id of something else: the part a work order
 * builds, the program an issue belongs to, the definition a usage is of. The
 * server answers from such an id afterwards, and it files the item where the
 * id points, so naming one is reaching it: whoever sends it must be able to
 * open it, as if it stood in the path.
 *
 * A type says here which of its body fields name something and what decides
 * about each. Core's own types are written out below; a module package adds
 * its types with `registerItemBodyGate`, from its data-layer registration, so
 * the rule holds on a deployment that switched the module's surface off.
 *
 * `requireNamedReach` is asked wherever a client's body becomes an item: the
 * generic routes, a type's own, the batches and sheet imports (when the
 * request is made) and the AI tools. It does not belong in the services: a
 * merge, a clone or a materialization writes stored rows on, and is authorized
 * for what it does.
 *
 * Only what is new is asked about. An id the row already carries, sent back
 * with the rest of a form, claims nothing: an issue two programs share stays
 * editable for a member of either.
 */

import { AccessControlService } from './AccessControlService'
import {
  requireDesignAccess,
  requireFileAccess,
  requireItemsAccess,
} from './access'
import { NotFoundError, PermissionDeniedError, ValidationError } from '@/errors'
import { ItemService } from '@/items/services/ItemService'

/** Assert the person may name every one of these in an item of this type. */
export type NamedIdsGate = (
  userId: string,
  ids: Array<string>,
  itemType: string,
) => Promise<unknown>

/** A create or update body, and the row it would change (none on a create). */
export interface ItemBody {
  userId: string
  itemType: string
  changes: Record<string, unknown>
  stored?: Record<string, unknown>
}

export interface ItemBodyGate {
  /** The fields that name something by id, or by a list of ids. */
  names?: Record<string, NamedIdsGate>
  /** Anything else that decides whether a client may send this body. */
  check?: (body: ItemBody) => void | Promise<void>
}

/** Registers a gate for the bodies of every item type. */
export const EVERY_ITEM_TYPE = '*'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The ids a field names that the row does not carry yet, spelled as the row
 * would hold them. A value that is no id is left to the type's own schema,
 * which refuses it.
 */
export function newlyNamed(
  { changes, stored }: Pick<ItemBody, 'changes' | 'stored'>,
  field: string,
): Array<string> {
  const known = new Set([stored?.[field]].flat())
  const ids = [changes[field]]
    .flat()
    .filter(
      (id): id is string => typeof id === 'string' && UUID_PATTERN.test(id),
    )
  return [...new Set(ids.map((id) => id.toLowerCase()))].filter(
    (id) => !known.has(id),
  )
}

/** A program is a boundary: whoever files something into it is one of its own. */
export async function requireProgramsAccess(
  userId: string,
  programIds: Array<string>,
): Promise<void> {
  for (const programId of programIds) {
    if (!(await AccessControlService.canAccessProgram(userId, programId))) {
      throw new PermissionDeniedError('program items', 'update')
    }
  }
}

async function requireDesignsAccess(
  userId: string,
  designIds: Array<string>,
): Promise<void> {
  for (const designId of designIds) await requireDesignAccess(userId, designId)
}

async function requireFilesAccess(
  userId: string,
  fileIds: Array<string>,
): Promise<void> {
  for (const fileId of fileIds) await requireFileAccess(fileId, userId)
}

/**
 * A usage stands for a definition of its own type, and the definition is
 * itself no usage. Everything that follows `usageOf` relies on both.
 */
async function requireDefinitions(
  userId: string,
  ids: Array<string>,
  itemType: string,
): Promise<void> {
  for (const [id, row] of await requireItemsAccess(userId, ids)) {
    if (row.isDeleted) throw new NotFoundError('Item', id)
    if (row.itemType !== itemType || row.usageOf !== null) {
      throw new ValidationError('An item can only be a usage of a definition', [
        {
          field: 'usageOf',
          message: `Must name a ${itemType} that is not a usage itself`,
        },
      ])
    }
  }
}

/**
 * A software item's source and build output are the source store's to set: the
 * pointers it writes are what later decides which files are served as the
 * item's own. Setting the build output on an existing item is an ordinary
 * edit, and is asked about like any other file.
 */
function refuseSourcePointersOnCreate({ changes, stored }: ItemBody): void {
  if (stored) return
  for (const field of [
    'manifestId',
    'draftManifestId',
    'buildArtifactFileId',
  ]) {
    if (changes[field] !== undefined && changes[field] !== null) {
      throw new ValidationError(
        'A new software item has no source and no build output yet',
        [{ field, message: 'Set by importing source, or on the item itself' }],
      )
    }
  }
}

const gates = new Map<string, Array<ItemBodyGate>>([
  [EVERY_ITEM_TYPE, [{ names: { usageOf: requireDefinitions } }]],
  ['Document', [{ names: { fileId: requireFilesAccess } }]],
  [
    'Issue',
    [
      {
        names: {
          programId: requireProgramsAccess,
          designIds: requireDesignsAccess,
          affectedItemIds: requireItemsAccess,
        },
      },
    ],
  ],
  [
    'Software',
    [
      {
        names: { buildArtifactFileId: requireFilesAccess },
        check: refuseSourcePointersOnCreate,
      },
    ],
  ],
  [
    'Task',
    [
      {
        names: {
          programId: requireProgramsAccess,
          parentTaskId: requireItemsAccess,
        },
      },
    ],
  ],
])

/**
 * Add what a module package's item type names in its bodies, or, with
 * `EVERY_ITEM_TYPE`, what no client may send for any type.
 */
export function registerItemBodyGate(
  itemType: string,
  gate: ItemBodyGate,
): void {
  gates.set(itemType, [...(gates.get(itemType) ?? []), gate])
}

/** The gates a body of this type goes through. */
export function itemBodyGatesOf(itemType: string): Array<ItemBodyGate> {
  return [...(gates.get(EVERY_ITEM_TYPE) ?? []), ...(gates.get(itemType) ?? [])]
}

/**
 * Assert the person may send this body: they can open everything it newly
 * names, and it sets nothing that is not theirs to set. `stored` is the item
 * as it is now, or nothing when the body would create one.
 */
export async function requireNamedReach(
  userId: string,
  itemType: string,
  changes: object,
  stored?: object | null,
): Promise<void> {
  await requireReachOfBodies(userId, itemType, [
    {
      userId,
      itemType,
      changes: { ...changes },
      stored: stored ? { ...stored } : undefined,
    },
  ])
}

/** The same for many new items at once, before any of them is queued. */
export async function requireNamedReachOfRows(
  userId: string,
  itemType: string,
  rows: Array<object>,
): Promise<void> {
  await requireReachOfBodies(
    userId,
    itemType,
    rows.map((row) => ({ userId, itemType, changes: { ...row } })),
  )
}

/** Each field is asked about once, for everything the bodies name in it. */
async function requireReachOfBodies(
  userId: string,
  itemType: string,
  bodies: Array<ItemBody>,
): Promise<void> {
  for (const { names = {}, check } of itemBodyGatesOf(itemType)) {
    for (const [field, gate] of Object.entries(names)) {
      const ids = new Set(bodies.flatMap((body) => newlyNamed(body, field)))
      if (ids.size > 0) await gate(userId, [...ids], itemType)
    }
    if (check) for (const body of bodies) await check(body)
  }
}

/**
 * The same for an edit of an item by its id, judged as the type the item is:
 * a type's own route reaches whatever item its path names. `changes` is the
 * body as the route's schema passed it.
 */
export async function requireNamedReachOnItem(
  userId: string,
  itemId: string,
  changes: unknown,
): Promise<void> {
  const stored = await ItemService.findById(itemId)
  if (stored)
    await requireNamedReach(userId, stored.itemType, changes as object, stored)
}
