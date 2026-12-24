// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a materialization may do, decided before it does any of it.
 *
 * Materialization creates and changes items through the services, which do not
 * ask who is calling. Everything a person would be asked for on the way — the
 * design they may open, the role permission of each thing they create, the
 * assembly they may edit — is asked here, once, against the artifacts exactly
 * as the run will use them. A session's owner writes those artifacts, so an
 * item id in them is a request, not a fact.
 *
 * A refusal leaves nothing behind: no design, no change order, no item and no
 * claim on the session.
 */

import { and, eq, inArray, not } from 'drizzle-orm'
import { hasPermission } from '@cascadia/commons/auth/permissions'
import { ErrorCode } from '@cascadia/commons/errors/codes'
import { isSharedWithSource } from './variant'
import type { DesignSession } from './session-service'
import type {
  BomNodeDraft,
  DesignArtifacts,
  MaterializationJournal,
  MaterializationPlan,
} from './types'
import type { EditContext, ItemRow } from '@/services/system-edit'
import { requireItemsAccess } from '@/auth/access'
import { intersectPermissions } from '@/auth/api-key-utils'
import { mayCreateDesignIn } from '@/auth/design-authority'
import { permissionService } from '@/auth/permission-service'
import { requireSessionDesign } from '@/auth/session-access'
import { db } from '@/db'
import { notWorkingRevision } from '@/db/filters'
import { itemRelationships, items } from '@/db/schema'
import { AppError, PermissionDeniedError, ValidationError } from '@/errors'
import { getResourceType } from '@/items/item-type-resources'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { RevisionService } from '@/services/RevisionService'
import { UsageService } from '@/services/UsageService'
import { mainVersions } from '@/services/main-version'
import {
  assertReleasable,
  listsBomLine,
  visibleItemsByMaster,
} from '@/services/system-edit'

/** Who a materialization acts for, and what their credentials allow. */
export interface MaterializationActor {
  userId: string
  /** The scope of the API key the request came with; null without one. */
  keyScope: Record<string, Array<string>> | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The item a reused BOM node names. */
export function reusedItemId(node: BomNodeDraft): string {
  return node.existingItemId ?? node.tempId
}

/**
 * Name a reused part that was a draft when the session wrote it down by the
 * version its first release made of it.
 *
 * That release can put another row in the draft's place. Whatever PLM keeps
 * moves over with it (`services/first-release.ts` in the api), but a session's
 * artifacts are the session's to write. So the run looks it up, in memory.
 */
export async function followFirstReleases(
  artifacts: DesignArtifacts,
): Promise<void> {
  const root = artifacts.bom?.rootAssembly
  if (!root) return
  const nodes: Array<BomNodeDraft> = []
  const collect = (node: BomNodeDraft) => {
    nodes.push(node)
    node.children.forEach(collect)
  }
  collect(root)
  const sources = Object.values(artifacts.variant?.sourceItems ?? {})
  const named = [
    ...nodes.flatMap((node) => node.existingItemId ?? []),
    ...sources.map((source) => source.itemId),
  ].filter((id) => UUID.test(id))
  if (named.length === 0) return

  const replaced = await db
    .select({
      id: items.id,
      masterId: items.masterId,
      designId: items.designId,
    })
    .from(items)
    .where(
      and(
        inArray(items.id, named),
        eq(items.isCurrent, false),
        not(notWorkingRevision()),
      ),
    )
  const successors = new Map<string, string>()
  for (const designId of new Set(replaced.map((row) => row.designId))) {
    if (!designId) continue
    const ofDesign = replaced.filter((row) => row.designId === designId)
    const onMain = await mainVersions(
      designId,
      ofDesign.map((row) => row.masterId),
    )
    for (const { id, masterId } of ofDesign) {
      const released = onMain.get(masterId)
      if (released && !RevisionService.isWorkingRevision(released.revision)) {
        successors.set(id, released.id)
      }
    }
  }
  for (const node of nodes) {
    if (!node.existingItemId) continue
    node.existingItemId =
      successors.get(node.existingItemId) ?? node.existingItemId
  }
  for (const source of sources) {
    source.itemId = successors.get(source.itemId) ?? source.itemId
  }
}

/**
 * A reused part as the design being built meets it.
 *
 * - `here`: a part of that design. `item` is the version the session's change
 *   order shows, or main's, whichever version the BOM named.
 * - `library`: a library's part, referenced as it is.
 * - `foreign`: another design's, brought in as a usage.
 */
export interface ReusedPart {
  origin: 'here' | 'library' | 'foreign'
  item: ItemRow
}

export async function resolveReusedPart(
  node: BomNodeDraft,
  named: ItemRow,
  context: EditContext | null,
): Promise<ReusedPart> {
  if (named.isDeleted || named.itemType !== 'Part' || !named.designId) {
    throw new ValidationError(
      `"${node.name}" cannot be reused: ${named.itemNumber} is not a part of any design or library`,
    )
  }
  if (named.designId === context?.designId) {
    const visible = await visibleItemsByMaster(context, [named.masterId])
    const item = visible.get(named.masterId)
    if (!item) {
      throw new ValidationError(
        `"${node.name}" cannot be reused: ${named.itemNumber} is not on this design's main, nor on the session's change order`,
      )
    }
    return { origin: 'here', item }
  }
  const owner = await DesignService.getById(named.designId)
  return {
    origin: owner?.designType === 'Library' ? 'library' : 'foreign',
    item: named,
  }
}

/** The usage of a definition the context sees, if the design has one. */
export async function visibleUsage(
  definitionId: string,
  context: EditContext | null,
): Promise<ItemRow | undefined> {
  if (!context) return undefined
  return (
    (await UsageService.findUsageInDesign(
      definitionId,
      context.designId,
      context.branchId,
    )) ?? undefined
  )
}

/** An item and everything beneath it: what copying it in would read. */
async function bomSubtreeIds(rootItemId: string): Promise<Array<string>> {
  const seen = new Set([rootItemId])
  let level = [rootItemId]
  while (level.length > 0) {
    const lines = await db
      .select({ targetId: itemRelationships.targetId })
      .from(itemRelationships)
      .where(
        and(
          inArray(itemRelationships.sourceId, level),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )
    level = [...new Set(lines.map((line) => line.targetId))].filter(
      (id) => !seen.has(id),
    )
    for (const id of level) seen.add(id)
  }
  return [...seen]
}

/**
 * The design code a session's materialization uses, derived from the session
 * rather than from the clock.
 *
 * A run that crashed after `DesignService.create` committed but before its
 * journal write has to recognise that design when it resumes, and a timestamp
 * code never matches one — so the previous shape created a second design, a
 * second main branch, and a second set of item numbers for the same session.
 * `designs.code` is UNIQUE, which makes the derived code both the
 * reconciliation key and the backstop against two runs racing into two
 * designs. Twelve hex digits keep the code short enough to sit inside an item
 * number (numbering schemes may embed the design code) while leaving
 * collisions at 2^-48 per pair.
 */
export function sessionDesignCode(sessionId: string): string {
  return `CD-${sessionId.replace(/-/g, '').slice(0, 12).toUpperCase()}`
}

/** The design a run writes to. */
export interface TargetDesign {
  id: string
  name: string | null
}

/**
 * The design a run of this session will write to, or null when it will make
 * one: the design the session names, else the one an earlier run made.
 *
 * With `journal` the one that run left. It names the design it made, unless
 * the run stopped between the two; then the design's code tells.
 */
export async function targetDesign(
  session: DesignSession,
  plan: MaterializationPlan,
  journal: MaterializationJournal | null,
): Promise<TargetDesign | null> {
  if (plan.targetDesignId) {
    return { id: plan.targetDesignId, name: plan.targetDesignName }
  }
  if (!journal) return null
  if (journal.designId) {
    return { id: journal.designId, name: journal.designName ?? null }
  }
  return DesignService.getByCode(sessionDesignCode(session.id))
}

/** What the run will do that somebody has to be allowed to do. */
interface PlannedWrites {
  createsParts: boolean
  editsAssemblies: boolean
}

/**
 * Refuse a materialization its actor could not do by hand, and answer with the
 * design it may write to: null for one it is to create.
 *
 * `creates` names the item types the run makes besides parts. Resumed runs are
 * checked like first ones: a journal says what was done, not what is allowed,
 * and the design it names can have left the actor's reach since.
 */
export async function authorizeMaterialization(
  session: DesignSession,
  artifacts: DesignArtifacts,
  plan: MaterializationPlan,
  actor: MaterializationActor,
  creates: ReadonlyArray<string>,
): Promise<TargetDesign | null> {
  const journal = session.materializationJournal
  const target = await targetDesign(session, plan, journal)
  await requireSessionDesign(actor.userId, {
    programId: session.programId,
    designId: target?.id,
  })

  const context: EditContext | null = target
    ? { designId: target.id, branchId: journal?.ecoBranchId ?? undefined }
    : null
  const writes = await planWrites(artifacts, plan, context, session, actor)

  const allowed = intersectPermissions(
    await permissionService.getUserPermissions(actor.userId),
    actor.keyScope,
  )
  const need = (
    resource: ReturnType<typeof getResourceType>,
    action: 'create' | 'update',
  ) => {
    if (!hasPermission(allowed, resource, action)) {
      throw new PermissionDeniedError(resource, action)
    }
  }
  if (writes.createsParts) need('parts', 'create')
  if (writes.editsAssemblies) need('parts', 'update')
  for (const itemType of creates) need(getResourceType(itemType), 'create')

  if (plan.mode === 'eco_required' && !journal?.ecoId) {
    need('change_orders', 'create')
    const member = await ProgramService.getMember(
      session.programId,
      actor.userId,
    )
    if (member && !member.canCreateEco) {
      throw new PermissionDeniedError('change order', 'create')
    }
  }
  if (!target) await requireDesignCreation(session, plan, actor)
  return target
}

/**
 * The right to create a design in the session's program: the one
 * `POST /designs` asks for, and an API key has to cover it too.
 */
async function requireDesignCreation(
  session: DesignSession,
  plan: MaterializationPlan,
  actor: MaterializationActor,
): Promise<void> {
  if (actor.keyScope && !hasPermission(actor.keyScope, 'designs', 'create')) {
    throw new PermissionDeniedError('designs', 'create')
  }
  if (await mayCreateDesignIn(actor.userId, session.programId)) return
  throw new AppError(
    ErrorCode.PERMISSION_DENIED,
    `This session creates a new design, and that needs the "Manage Designs" right in ${plan.programName ?? 'its program'}. ` +
      'Ask the program for that right and materialize again: nothing was created and the session is as you left it.',
    { context: { resource: 'designs', operation: 'create' } },
  )
}

/**
 * Walk the BOM as the run will, checking every item it names, and say what
 * the run writes. Mirrors `createPartNode` in `materialize.ts`.
 */
async function planWrites(
  artifacts: DesignArtifacts,
  plan: MaterializationPlan,
  context: EditContext | null,
  session: DesignSession,
  actor: MaterializationActor,
): Promise<PlannedWrites> {
  const writes: PlannedWrites = { createsParts: false, editsAssemblies: false }
  const root = artifacts.bom?.rootAssembly
  if (!root) return writes

  const ids: Array<string> = []
  const collect = (node: BomNodeDraft) => {
    if (node.existingItemId) ids.push(node.existingItemId)
    else if (!node.isNew) ids.push(node.tempId)
    node.children.forEach(collect)
  }
  collect(root)
  if (ids.some((id) => !UUID.test(id))) {
    throw new ValidationError(
      'A part the BOM reuses does not name an existing item',
    )
  }
  const named = await requireItemsAccess(actor.userId, ids)
  const landed = new Set(session.materializationJournal?.relationships)

  // An assembly of a library, or of another design, is used as it stands. A
  // part this session drew under one is refused rather than left out; what
  // the source of a variant had there is not this session's to defend.
  const refuseNewLines = async (
    node: BomNodeDraft,
    item: ItemRow,
    origin: ReusedPart['origin'],
  ): Promise<void> => {
    if (isSharedWithSource(artifacts, node)) return
    for (const child of node.children) {
      const childItem = child.isNew ? undefined : named.get(reusedItemId(child))
      if (!childItem || !(await listsBomLine(item.id, childItem.masterId))) {
        throw new ValidationError(
          `"${child.name}" cannot be added to ${item.itemNumber}: that assembly belongs to ${origin === 'library' ? 'a library' : 'another design'} and is used as it is. Reopen the BOM and draw a new assembly here, or leave "${child.name}" out.`,
        )
      }
      await refuseNewLines(child, childItem, origin)
    }
  }

  // Answers with the master of the item the node will be, where there is one
  // already: what an assembly above it may already list.
  const visit = async (node: BomNodeDraft): Promise<string | undefined> => {
    if (node.isNew) {
      writes.createsParts = true
      for (const child of node.children) await visit(child)
      return undefined
    }

    const part = await resolveReusedPart(
      node,
      named.get(reusedItemId(node))!,
      context,
    )
    if (part.origin !== 'here') {
      await refuseNewLines(node, part.item, part.origin)
      if (part.origin === 'library') return part.item.masterId
      const usage = await visibleUsage(part.item.id, context)
      if (usage) return usage.masterId
      await requireItemsAccess(actor.userId, await bomSubtreeIds(part.item.id))
      writes.createsParts = true
      return undefined
    }

    let adds = false
    for (const child of node.children) {
      const childMaster = await visit(child)
      if (landed.has(`${node.tempId}->${child.tempId}`)) continue
      adds ||= !childMaster || !(await listsBomLine(part.item.id, childMaster))
    }
    if (adds) {
      writes.editsAssemblies = true
      if (plan.mode === 'eco_required' || context?.branchId) {
        await assertReleasable(part.item)
      } else {
        await ItemService.requireContentEditable(part.item, actor.userId)
      }
    }
    return part.item.masterId
  }
  await visit(root)
  return writes
}
