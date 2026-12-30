// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { eq, inArray } from 'drizzle-orm'
import { AccessControlService } from './AccessControlService'
import { itemAccessRuleOf } from './item-access-rules'
import { assertItemTypeEnabled } from '@/modules/enablement'
import { assertDesignModuleVisible } from '@/modules/visibility'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { designsChangedBy } from '@/services/design-boundary'
import { ProgramService } from '@/services/ProgramService'
import { FileService } from '@/vault/services/FileService'
import { db } from '@/db'
import {
  issueDesigns,
  issues,
  itemRelationships,
  items,
} from '@/db/schema/items'
import {
  AppError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '@/errors'

/**
 * Verify user can access a design. Throws PermissionDeniedError if not.
 * Handles the cross-program-authority bypass internally via AccessControlService.
 */
export async function requireDesignAccess(
  userId: string,
  designId: string,
): Promise<void> {
  const canAccess = await AccessControlService.canAccessDesign(userId, designId)
  if (!canAccess) {
    throw new PermissionDeniedError('design', 'read')
  }
  // A design of a type a feature module owns (`FeatureModuleDef.designTypes`)
  // is that module's. With the module switched off it is kept but not served,
  // by id any more than in a list — and the same goes for every item in it,
  // which reaches this gate through `requireItemAccess`. Asked after the
  // access check, so a caller who could not have read the design learns
  // nothing new from the refusal.
  await assertDesignModuleVisible(designId)
}

/**
 * Assert the caller may *act on* a design — tag it, lock or archive its
 * branches, delete either.
 *
 * The read companion above admits a design carrying no program to every
 * authenticated user, deliberately: a design is program-less between creation
 * and assignment, and hiding it then would hide it from whoever just made it.
 * That is a *read* policy, decided once in `canAccessDesign`.
 *
 * Three write routes re-derived it inline as `if (design.programId) { …role
 * check… }` with no else, which silently extends "everyone may see it" to
 * "everyone may change it": `DELETE /tags/:id` destroys a named release or
 * baseline pointer on that reasoning, and `PUT /branches/:id` archives a
 * branch, discarding in-flight work. Neither declared a permission tuple
 * either, so nothing else stood behind the fall-through.
 *
 * So the null arm here closes rather than opens, which is the rule this
 * codebase has already applied twice to the same shape: a work order naming no
 * program (the Manufacturing package's registered rule) and a change order
 * linking no design are both reachable by cross-program authority alone.
 *
 * Cross-program authority is checked first so it also covers the null arm — an
 * administrator can still reach an unassigned design in order to assign it.
 * `PUT /branches/:id` gains that bypass, which its inline check never
 * consulted: a cross-program administrator could not previously lock a branch
 * in a program they were not a member of.
 */
export async function requireDesignManageAuthority(
  userId: string,
  designId: string,
  action: string,
): Promise<void> {
  const design = await DesignService.getById(designId)
  if (!design) throw new NotFoundError('Design', designId)

  if (await AccessControlService.hasCrossProgramAccess(userId)) return

  const role = design.programId
    ? await ProgramService.getUserRole(userId, design.programId)
    : null
  if (role !== 'admin' && role !== 'lead') {
    throw new PermissionDeniedError('design', action)
  }
}

/**
 * The designs a change order touches, split by whether this caller reaches them.
 *
 * A change order spans designs and none of them is primary, so "may this user
 * see this ECO" is not a single yes/no over one design — it is an intersection.
 * Reaching *any* linked design is enough to have business with the ECO; the
 * designs the caller does not reach are what the detail views redact.
 *
 * `restrictedCount` is deliberately not returned. Callers get a boolean,
 * because how many items or designs sit behind the boundary is itself a
 * disclosure — it sizes a program the caller cannot open.
 *
 * Whether anything is withheld is judged on every design the ECO *changes*
 * (`designsChangedBy`), not only on its links: the boolean is what submitting
 * and releasing are gated on, and those act on its branches and its affected
 * items. Opening it stays a question about the links.
 */
export async function resolveChangeOrderDesignScope(
  userId: string,
  changeOrderId: string,
): Promise<{
  /** Every design linked to the ECO. */
  linked: Array<string>
  /** Every design it changes: the linked ones, and any its content names. */
  changed: Array<string>
  /** The subset this caller may read. */
  reachable: Array<string>
  /** Whether anything was withheld — never how much. */
  hasRestricted: boolean
  /** Cross-program authority: bounded by nothing, including "no links at all". */
  unrestricted: boolean
}> {
  const { linked, all: changed } = await designsChangedBy(changeOrderId)

  const scope = await AccessControlService.getAccessibleDesignIds(userId)
  if (scope === null) {
    return {
      linked,
      changed,
      reachable: linked,
      hasRestricted: false,
      unrestricted: true,
    }
  }

  const allowed = new Set(scope)
  const reachable = linked.filter((id) => allowed.has(id))
  return {
    linked,
    changed,
    reachable,
    hasRestricted: changed.some((id) => !allowed.has(id)),
    unrestricted: false,
  }
}

/**
 * Assert the caller may open this change order at all, and return its scope.
 *
 * Reaching none of its designs means the ECO is not theirs to see. An ECO with
 * no design links at all is that case for everyone *except* cross-program
 * authority — which is the point: creation requires a design, so a link-less
 * row predates the invariant and someone has to be able to open it and repair
 * it. Testing `reachable` alone would have locked administrators out of
 * exactly the rows only they can fix.
 */
export async function requireChangeOrderAccess(
  userId: string,
  changeOrderId: string,
) {
  const scope = await resolveChangeOrderDesignScope(userId, changeOrderId)
  if (!scope.unrestricted && scope.reachable.length === 0) {
    throw new PermissionDeniedError('change order', 'read')
  }
  return scope
}

/**
 * Verify user can access the design that a branch belongs to.
 * Throws PermissionDeniedError if the branch is missing or unreachable —
 * deliberately the same error for both, mirroring `canAccessDesign`, which
 * already collapses a missing design into the same `false` as an
 * inaccessible one. A NotFoundError here would let a caller distinguish "no
 * such branch" from "that branch is real but out of reach," turning a branch
 * id gathered elsewhere into an oracle for what exists in a program they
 * cannot open.
 * Returns the branch for convenience.
 */
export async function requireBranchAccess(
  userId: string,
  branchId: string,
): Promise<{
  branch: NonNullable<Awaited<ReturnType<typeof BranchService.getById>>>
  designId: string
}> {
  const branch = await BranchService.getById(branchId)
  if (!branch) throw new PermissionDeniedError('branch', 'read')

  await requireDesignAccess(userId, branch.designId)
  return { branch, designId: branch.designId }
}

/**
 * Resolve an item and assert the caller may reach it.
 *
 * RBAC answers "may this user read parts"; this answers "may they read *this*
 * part". Type permission is instance-blind, so without this a viewer in one
 * program could read, and in several places write, every item in every other
 * program by knowing an id.
 *
 * Some types are delegated rather than checked here, all for one reason: their
 * `items.designId` is NULL, so the `item.designId` arm below passes vacuously
 * and gates nothing at all.
 *
 *  - ChangeOrder → `requireChangeOrderAccess`. An ECO's designs hang off
 *    `change_order_designs`.
 *  - Issue → `requireIssueAccess`, for that reason and one more: an issue may
 *    carry a design, a program, a set of design links, or none of them, and
 *    the arm below sees only the first.
 *  - A type whose module registered a rule (`registerItemAccessRule` in
 *    `./item-access-rules`) → that rule's `require`. A module package's type
 *    may be unversioned and belong to no design, naming a program or a part
 *    lineage on its own row instead.
 *
 * These are the same types `accessScopeCondition` in `@/db/filters` treats as
 * self-scoped, and each arm here is the one-row twin of that type's arm
 * there — for a registered type, the two halves of one rule. Both surfaces
 * have to draw the boundary in the same place: one admitting what the other
 * refuses is the failure these arms exist to fix. Until registered types were
 * dispatched here, such a row was gated by authentication alone on 31
 * generic-router surfaces plus the AI/MCP tool handlers, while the item list
 * and the typed routers refused the very same rows.
 *
 * Dispatching here rather than only from each type's own router is what
 * covers the generic `/items/:id` sub-routes — transition, lock,
 * relationships, files, checkout — and the AI tool handlers, which all reach
 * those types through this one function and no other.
 *
 * One consequence worth knowing: a registered rule may throw `NotFoundError`
 * when the type's own row is missing, so an `items` row with no extension row
 * answers 404 rather than passing; the two-table pattern makes that
 * unreachable, but it is a status change, not only a 403 change.
 *
 * A Task is deliberately *not* dispatched, and that silence is a ruling rather
 * than the oversight it resembles. A task carries no design of its own, so it
 * falls through to the `item.designId` arm below — which for a design-less row
 * passes vacuously — and stays reachable by any authenticated caller holding
 * `tasks:read`. `tasks.program_id` exists but nothing supplies it, and the
 * chain a reader reaches for, `assignee` → `program_members`, is a circle
 * rather than a derivation: it takes the boundary from the very membership
 * table the boundary is checked against, and resolves "exactly one" only on a
 * single-program install, where it looks right while being wrong by
 * construction. The full reasoning — including why requiring a program is a
 * two-part product change rather than a predicate flip — is recorded on
 * `accessScopeCondition` in `@/db/filters`, and it is recorded in both
 * places on purpose: this gate and that predicate must not drift, because one
 * surface admitting what the other refuses is the failure the ChangeOrder and
 * Issue arms exist to fix.
 *
 * Takes an id or a row already in hand, and returns the row, so a handler that
 * needs the item does not read it twice. Soft-deleted items are deliberately
 * not filtered out here. `items.isDeleted` is the authoritative marker the rest
 * of the system keys on — always through `notDeleted()` in `@/db/filters`,
 * which is now its only spelling — and `deletedAt`/`deletedBy` are the audit
 * stamp the ECO merge writes alongside it (`ChangeOrderMergeService`,
 * the `changeType === 'deleted'` arm), never on their own and never read back.
 * This helper answers authorization only: a soft-deleted row keeps its
 * `designId`, so the boundary drawn here is still the right one, and existence
 * policy stays with the readers that already elide or 404 such rows.
 *
 * Lives beside `requireFileAccess` for the same reason it does: a module
 * contributing an item action can reuse it without importing a route module.
 */
export async function requireItemAccess(
  userId: string,
  itemOrId: string | typeof items.$inferSelect,
): Promise<typeof items.$inferSelect> {
  const item =
    typeof itemOrId === 'string'
      ? await db.query.items.findFirst({ where: eq(items.id, itemOrId) })
      : itemOrId

  if (!item) {
    throw new NotFoundError(
      'Item',
      typeof itemOrId === 'string' ? itemOrId : '',
    )
  }

  // An item of a feature module the deployment switched off is kept and not
  // served. This is the by-id half of the rule the listings apply: without it
  // the generic `/items/:id` router, the AI tools and anything else that
  // takes an item id would answer for a row no list will show.
  assertItemTypeEnabled(item.itemType)

  if (item.itemType === 'ChangeOrder') {
    await requireChangeOrderAccess(userId, item.id)
    return item
  }

  if (item.itemType === 'Issue') {
    await requireIssueAccess(userId, item)
    return item
  }

  // A type a module package brought, whose reach is its own row's to say.
  const rule = itemAccessRuleOf(item.itemType)
  if (rule) {
    await rule.require(userId, item.id)
    return item
  }

  if (item.designId) await requireDesignAccess(userId, item.designId)
  return item
}

/**
 * `requireItemAccess` for a list of ids, returning the rows by id.
 *
 * This is the gate for items a request names in its **body** rather than its
 * path. The `access:` handler option cannot cover those — it runs before the
 * body is read — so a route that links, allocates or relates one item to
 * another has to charge the far end itself, and every such route was charging
 * only the near one. Knowing a UUID was then enough to write an edge across a
 * program boundary, and to learn from the response that the item exists.
 *
 * Each id goes through `requireItemAccess` rather than a `designId` comparison,
 * so the item types whose reach is not their design — ChangeOrder, Issue and
 * every type with a registered rule — keep the rules those arms encode. A `designId`-only
 * check would silently pass every ECO, whose `designId` is always null.
 *
 * Ids are de-duplicated and read in one query; the checks then run on rows
 * already in hand. An unknown id is a `NotFoundError` naming it, matching
 * what the by-id routes answer for the same id. As there, an id in capitals is
 * the same id; the answer is keyed by the ids as they were given.
 */
export async function requireItemsAccess(
  userId: string,
  itemIds: Array<string>,
): Promise<Map<string, typeof items.$inferSelect>> {
  const uniqueIds = [...new Set(itemIds)]
  if (uniqueIds.length === 0) return new Map()

  const rows = await db.query.items.findMany({
    where: inArray(items.id, uniqueIds),
  })
  const stored = new Map(rows.map((row) => [row.id, row]))
  const byId: typeof stored = new Map()
  for (const id of uniqueIds) {
    const row = stored.get(id.toLowerCase())
    if (!row) throw new NotFoundError('Item', id)
    byId.set(id, row)
  }
  await requireAccessToRows(userId, byId.values())

  return byId
}

/**
 * These items in groups that `requireItemAccess` cannot tell apart, in the
 * order they came: those of one type in one design. An item whose reach is its
 * own row's stands alone.
 */
function byAccessDecision(
  rows: Iterable<typeof items.$inferSelect>,
): Array<Array<typeof items.$inferSelect>> {
  const groups = new Map<string, Array<typeof items.$inferSelect>>()
  for (const row of rows) {
    const decidedByRow =
      row.itemType === 'ChangeOrder' ||
      row.itemType === 'Issue' ||
      itemAccessRuleOf(row.itemType) !== undefined
    const key = decidedByRow ? row.id : `${row.itemType}:${row.designId}`
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()]
}

/**
 * `requireItemAccess` for rows already in hand, asked once for each group of
 * them it answers alike: a copied assembly has thousands of parts in one or
 * two designs.
 */
export async function requireAccessToRows(
  userId: string,
  rows: Iterable<typeof items.$inferSelect>,
): Promise<void> {
  for (const group of byAccessDecision(rows)) {
    await requireItemAccess(userId, group[0]!)
  }
}

/**
 * The ids of those among these items that the caller may open: the same as a
 * question, for a caller that has another answer ready for an item out of
 * reach. An item of a feature module that is switched off is not served to
 * anyone, so it is not among them.
 */
export async function openableItems(
  userId: string,
  rows: Iterable<typeof items.$inferSelect>,
): Promise<Set<string>> {
  const openable = new Set<string>()
  for (const group of byAccessDecision(rows)) {
    try {
      await requireItemAccess(userId, group[0]!)
    } catch (error) {
      // A refusal is the answer; a failure to find out is not
      if (error instanceof AppError && error.httpStatus < 500) continue
      throw error
    }
    for (const row of group) openable.add(row.id)
  }
  return openable
}

/**
 * Both ends of one stored edge, by the edge's own id.
 *
 * A route that addresses an edge by an id names neither of the items it joins,
 * so it has nothing to charge until it reads the row. Without this, the
 * blanket `parts` tuple was the whole gate: any caller holding it could edit or
 * delete any edge in the instance by id, across every program, and the service
 * layer checks existence rather than access. Both ends are charged, because an
 * edge is equally a fact about each.
 */
export async function requireEdgeAccess(
  userId: string,
  relationshipId: string,
): Promise<{ sourceId: string; targetId: string }> {
  const [edge] = await db
    .select({
      sourceId: itemRelationships.sourceId,
      targetId: itemRelationships.targetId,
    })
    .from(itemRelationships)
    .where(eq(itemRelationships.id, relationshipId))
    .limit(1)

  if (!edge) throw new NotFoundError('ItemRelationship', relationshipId)

  await requireItemsAccess(userId, [edge.sourceId, edge.targetId])
  return edge
}

/**
 * Assert the caller may reach an issue.
 *
 * The mirror of the `Issue` arm in `accessScopeCondition`, for one row. An
 * issue is reachable when *any* of its three axes is:
 *
 *  - `items.design_id`, which every issue raised on an ECO or workspace branch
 *    carries (`ItemVersioningFacade.createOnBranch` stamps the branch's design
 *    onto whatever type it creates)
 *  - `issues.program_id`, from the CSV import wizard or the create-time
 *    derivation over the chosen designs
 *  - any `issue_designs` link, the designs the create form collects — one
 *    reachable link is enough, the rule `requireChangeOrderAccess` applies to an ECO
 *
 * An issue carrying none of them is reachable by cross-program authority
 * alone, the rule a program-less work order follows in its own package: a
 * row with no axis is a data gap someone has to open and repair, not a row
 * that sits outside every boundary. `programId` on `issueUpdateSchema` is what
 * makes that repair possible; without it this would strand the row forever.
 *
 * Takes the already-resolved `items` row so the caller does not read it twice.
 */
export async function requireIssueAccess(
  userId: string,
  item: typeof items.$inferSelect,
): Promise<void> {
  if (
    item.designId &&
    (await AccessControlService.canAccessDesign(userId, item.designId))
  ) {
    return
  }

  const issue = await db.query.issues.findFirst({
    where: eq(issues.itemId, item.id),
  })
  if (
    issue?.programId &&
    (await AccessControlService.canAccessProgram(userId, issue.programId))
  ) {
    return
  }

  const links = await db
    .select({ designId: issueDesigns.designId })
    .from(issueDesigns)
    .where(eq(issueDesigns.issueItemId, item.id))
  for (const link of links) {
    if (await AccessControlService.canAccessDesign(userId, link.designId)) {
      return
    }
  }

  if (await AccessControlService.hasCrossProgramAccess(userId)) return

  throw new PermissionDeniedError('issue', 'read')
}

/**
 * Assert the caller may reach the part lineage a masterId names.
 *
 * The AML is master-level data: an approved-manufacturer row is bound to a
 * part's `masterId` so it survives revisions, and therefore carries no
 * `designId` of its own. The part does, and whoever may reach the part may
 * reach its sourcing — which manufacturers a design has qualified is the
 * design's own commercial information.
 *
 * Any row of the lineage answers the question: every version of a part shares
 * its design. A master with no rows left, or whose part has no design, is
 * ungated for the same reason a design-less item is — the same rule a
 * physical instance, the other master-keyed surface, is authorized by.
 */
export async function requirePartMasterAccess(
  userId: string,
  partMasterId: string,
): Promise<void> {
  const partVersion = await db.query.items.findFirst({
    where: eq(items.masterId, partMasterId),
  })
  if (partVersion?.designId) {
    await requireDesignAccess(userId, partVersion.designId)
  }
}

/**
 * Resolve a file and assert the caller may see it.
 *
 * The design-level check is the one that matters: `documents:read` says the
 * user may read documents in general, while design membership says they may
 * read *this* one.
 *
 * Lives here rather than in `src/server/routes/files.ts` so a module
 * contributing a file action can reuse it without importing a route module —
 * which would drag that router's own `mountRoutes` call into the composition
 * root's load, before registration had finished.
 */
export async function requireFileAccess(fileId: string, userId: string) {
  const file = await FileService.getFileMetadata(fileId)
  if (!file) throw new NotFoundError('File', fileId)
  if (file.deletedAt) throw new ValidationError('File has been deleted')

  // Delegated to `requireItemAccess` rather than re-derived. This used to read
  // the item and check `if (item?.designId)`, which is the vacuous arm that
  // function's own docblock describes: ChangeOrder, Issue and the operational
  // types a module brings all carry `items.designId = NULL`, so an attachment
  // on any of them was gated by authentication alone across every file route. The
  // dispatch existed one function above and was never applied here.
  //
  // One behaviour change: a file pointing at an item row that no longer exists
  // now answers `NotFoundError` instead of being served. Items are soft-deleted
  // rather than removed, so this is the torn-row case, and refusing it matches
  // what the by-id item routes already answer for the same id.
  if (file.itemId) await requireItemAccess(userId, file.itemId)

  return file
}
