// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Materialization Service
 *
 * Converts the session's reviewed artifacts (requirements + BOM draft) into
 * real PLM data, and attaches the files the session generated along the way.
 * It is the session's last stage and its only write into PLM: until it runs,
 * a session owns no item, and abandoning one leaves nothing behind. The
 * contract is computed by plan() and shared between
 * preview() and execute(), so what the user is told will happen is exactly
 * what happens:
 *
 * - No target design: a new design is created in the session's program, then
 *   requirements, parts, and BOM relationships are created on its main branch
 *   in the 'Draft' lifecycle state. No ECO is involved — pre-release designs
 *   are directly editable, and revision letters are assigned later when the
 *   design is first released through an ECO.
 * - Existing pre-release design: same as above, minus the design creation.
 * - Existing design with released items: an ECO is created and the new items
 *   are added to its branch as 'added' working copies. Each is listed on the
 *   ECO with the 'release' change action by the create itself
 *   (`ItemService.createOnBranch` writes the affected-item row in the
 *   transaction that creates the item), not by anything here. They are
 *   released with revision letters when the ECO is reviewed, approved, and
 *   merged to main.
 *
 * It creates freely and changes nothing on its own authority. A line under an
 * assembly that was already there goes where a person's would: on main where
 * main may be edited, otherwise on that assembly's working copy on the ECO's
 * branch, checked out for the run (`SystemEdits`). What the user may do is
 * decided before the first write; see `materialize-access.ts`.
 */

import { and, asc, eq, inArray, or, sql } from 'drizzle-orm'
import {
  authorizeMaterialization,
  followFirstReleases,
  resolveReusedPart,
  reusedItemId,
  sessionDesignCode,
  targetDesign,
  visibleUsage,
} from './materialize-access'
import { DesignSessionService } from './session-service'
import { DesignSessionFileService } from './session-files'
import { resolveSessionBranchId } from './session-branch'
import { nextStageAfter } from './stage-flow'
import { buildOperations, involvedTempIds } from './work-instructions/blocks'
import { instructionContentWriter } from './work-instructions/content-writer'
import { activeRequirements } from './types'
import { reconcileVariant } from './variant'
import type { ItemBody } from '@/auth/item-body-gates'
import type { JudgedContent } from '@/items/hold-content'
import type { BaseItem, PersistedItem } from '@/items/types/base'
import type { EditContext, ItemRow } from '@/services/system-edit'
import type { DesignSession } from './session-service'
import type { MaterializationActor, TargetDesign } from './materialize-access'
import type { WorkInstructionDraft } from './multidomain-types'
import type {
  BomNodeDraft,
  DesignArtifacts,
  MaterializationJournal,
  MaterializationPlan,
  MaterializationPreview,
  MaterializationResult,
} from './types'
import { isItemTypeAvailable } from '@/modules/enablement'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { UsageService } from '@/services/UsageService'
import {
  SystemEdits,
  listsBomLine,
  visibleItemsByMaster,
} from '@/services/system-edit'
import { ProgramService } from '@/services/ProgramService'
import { BranchService } from '@/services/BranchService'
import { CatalogService } from '@/services/CatalogService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import {
  AlreadyExistsError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/errors'
import {
  cadJobOutputFormats,
  configuredCadOutputFormats,
} from '@/jobs/definitions/conversion/types'
import { requireItemsAccess } from '@/auth/access'
import { cadConverterModeFromEnv } from '@/jobs/definitions/conversion/mode'
import { serviceLogger } from '@/logging/logger'
import { db } from '@/db'
// Aliased: `preview()` builds a local `items` array of its own.
import { changeOrderDesigns, items as itemsTable } from '@/db/schema'
import { notDeleted } from '@/db/filters'

/**
 * Attribute key stamped onto everything materialization creates, so a run
 * that crashed between a create and its journal write can find the orphan on
 * resume instead of minting a second item for the same tempId.
 */
const MATERIALIZATION_KEY = 'materializationKey'

/**
 * The ECO's stand-in tempId. Requirements and BOM nodes carry LLM-generated
 * tempIds; the underscores keep this one out of that namespace.
 */
const CHANGE_ORDER_TEMP_ID = '__eco__'

/**
 * The change type a materialization's change order runs as. A design
 * session's output is an engineering change, so it is the standard ECO;
 * named once here rather than inlined where the change order is created.
 */
const MATERIALIZATION_CHANGE_TYPE = 'ECO'

/**
 * The marker is this service's word that it made an item, so nobody else may
 * give it: an item that would carry a new one is refused, whoever sends it.
 * One that is there already comes back with every save of the form.
 */
export function refuseForeignMarker({ changes, stored }: ItemBody): void {
  const sent = markerOf(changes)
  if (sent !== undefined && sent !== markerOf(stored)) {
    throw new ValidationError('This attribute is set by the design engine', [
      { field: 'attributes', message: `"${MATERIALIZATION_KEY}" is reserved` },
    ])
  }
}

function markerOf(item: Record<string, unknown> | undefined): unknown {
  return (item?.attributes as Record<string, unknown> | null | undefined)?.[
    MATERIALIZATION_KEY
  ]
}

/** The marker value: unique per (session, tempId) pair. */
function materializationKey(sessionId: string, tempId: string): string {
  return `${sessionId}:${tempId}`
}

/**
 * The item a previous run created under this marker, if there is one.
 *
 * Containment rather than `attributes->>'materializationKey' = …`: the GIN
 * index on `items.attributes` answers `@>` and cannot answer a key
 * extraction, so the extraction form would sequential-scan every item in the
 * instance. Ordered by creation so a marker that ever matches more than one
 * row — a later revision copies attributes forward — still resolves to the
 * row materialization itself created.
 *
 * Only what stands in the run's own design is its own work: an item by its
 * design, the change order by its link to it, which its creation makes in the
 * same step. A marker found anywhere else was not left by this run.
 */
async function findByMaterializationKey(
  key: string,
  designId: string,
): Promise<{ itemId: string; itemNumber: string } | null> {
  const rows = await db
    .select({ id: itemsTable.id, itemNumber: itemsTable.itemNumber })
    .from(itemsTable)
    .where(
      and(
        sql`${itemsTable.attributes} @> ${JSON.stringify({ [MATERIALIZATION_KEY]: key })}::jsonb`,
        or(
          eq(itemsTable.designId, designId),
          inArray(
            itemsTable.id,
            db
              .select({ id: changeOrderDesigns.changeOrderId })
              .from(changeOrderDesigns)
              .where(eq(changeOrderDesigns.designId, designId)),
          ),
        ),
        notDeleted(),
      ),
    )
    .orderBy(asc(itemsTable.createdAt))
    .limit(1)

  const row = rows.at(0)
  return row ? { itemId: row.id, itemNumber: row.itemNumber } : null
}

/** One item version by id, which must exist. */
async function itemRow(itemId: string): Promise<ItemRow> {
  const rows = await db
    .select()
    .from(itemsTable)
    .where(eq(itemsTable.id, itemId))
    .limit(1)
  const row = rows.at(0)
  if (!row) throw new NotFoundError('Item', itemId)
  return row
}

/**
 * The requirements a session materializes: those not rejected, where this
 * deployment has the type. Without it they stay the design brief they
 * already are.
 */
function requirementsToCreate(artifacts: DesignArtifacts) {
  return isItemTypeAvailable('Requirement')
    ? activeRequirements(artifacts.requirements)
    : []
}

/** The work instructions a session materializes, on the same terms. */
function instructionsToCreate(artifacts: DesignArtifacts) {
  return (
    workInstructionsAvailable()
      ? (artifacts.workInstructions?.instructions ?? [])
      : []
  ).filter((draft) => draft.steps.length > 0)
}

/**
 * A value as JSON would store it: `undefined` members dropped, dates as ISO
 * strings, nothing that is not a JSON value left inside.
 */
function toJsonValue<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown
}

export class MaterializationService {
  /**
   * Determine what materialization will do for this session.
   *
   * preview() displays this plan and execute() follows it — keep all
   * mode/target decisions here so the two cannot drift apart.
   */
  static async plan(session: DesignSession): Promise<MaterializationPlan> {
    const program = await ProgramService.getById(session.programId)
    const programName = program?.name ?? null

    if (!session.designId) {
      return {
        mode: 'create_design',
        supported: true,
        programId: session.programId,
        programName,
        targetDesignId: null,
        targetDesignName: null,
        newDesignName: session.title ?? 'Collaborative Design',
        initialState: 'Draft',
        targetBranch: 'main',
      }
    }

    const design = await DesignService.getById(session.designId)
    const targetDesignName = design?.name ?? design?.code ?? null
    const isProtected = await BranchService.isMainBranchProtected(
      session.designId,
    )

    if (isProtected) {
      return {
        mode: 'eco_required',
        supported: true,
        programId: session.programId,
        programName,
        targetDesignId: session.designId,
        targetDesignName,
        ecoName: `ECO for ${session.title ?? 'Collaborative Design'}`,
        initialState: 'Draft',
        targetBranch: 'main',
      }
    }

    return {
      mode: 'add_to_design',
      supported: true,
      programId: session.programId,
      programName,
      targetDesignId: session.designId,
      targetDesignName,
      initialState: 'Draft',
      targetBranch: 'main',
    }
  }

  /**
   * Generate a preview of what materialization will create.
   */
  static async preview(
    session: DesignSession,
  ): Promise<MaterializationPreview> {
    const plan = await this.plan(session)

    const artifacts = session.artifacts
    if (!artifacts?.bom) {
      return {
        plan,
        newPartsCount: 0,
        reusedPartsCount: 0,
        newRequirementsCount: 0,
        bomRelationshipsCount: 0,
        items: [],
      }
    }

    // A variant's shared parts are derived, never remembered (see
    // `variant.ts`); derive them here exactly as execute() will, so the
    // preview counts what execution creates.
    reconcileVariant(artifacts)
    const bom = artifacts.bom

    // Count parts
    let newParts = 0
    let reusedParts = 0
    let bomRelationships = 0
    const items: MaterializationPreview['items'] = []

    function walkNode(node: BomNodeDraft) {
      if (node.isNew) {
        newParts++
      } else {
        reusedParts++
      }

      items.push({
        tempId: node.tempId,
        name: node.name,
        itemType: 'Part',
        isNew: node.isNew,
        existingItemNumber: node.existingItemNumber,
      })

      bomRelationships += node.children.length

      for (const child of node.children) {
        walkNode(child)
      }
    }

    walkNode(bom.rootAssembly)

    const requirements = requirementsToCreate(artifacts)
    const newRequirementsCount = requirements.length

    // Add requirements to items list
    for (const req of requirements) {
      items.push({
        tempId: req.tempId,
        name: req.name,
        itemType: 'Requirement',
        isNew: true,
      })
    }

    const instructions = instructionsToCreate(artifacts)
    for (const draft of instructions) {
      items.push({
        tempId: `wi:${draft.id}`,
        name: draft.name,
        itemType: 'WorkInstruction',
        isNew: true,
      })
    }

    return {
      plan,
      newPartsCount: newParts,
      reusedPartsCount: reusedParts,
      newRequirementsCount,
      bomRelationshipsCount: bomRelationships,
      newWorkInstructionsCount: instructions.length,
      items,
    }
  }

  /**
   * Execute materialization following the plan: create the design if needed,
   * create all requirements, parts, and BOM relationships in 'Draft' state on
   * the target design's main branch (or the ECO's), then attach the session's
   * staged files to the items they were generated for.
   *
   * The one way into PLM, so it is where the actor's rights are checked: a
   * caller has established that they own the session, and nothing else.
   */
  static async execute(
    given: DesignSession,
    actor: MaterializationActor,
  ): Promise<MaterializationResult> {
    const { userId } = actor
    // With the journal as it stands now: what an earlier run left decides
    // which design this one writes to, and so what is checked below.
    const current = await DesignSessionService.getById(given.id)
    const session: DesignSession = {
      ...given,
      materializationJournal: current?.materializationJournal ?? null,
    }
    const artifacts = session.artifacts
    if (!artifacts?.bom) {
      throw new ValidationError('No BOM to materialize')
    }

    const plan = await this.plan(session)
    if (!plan.supported) {
      throw new ValidationError(
        plan.blockedReason ??
          'Materialization is not supported for this target design',
      )
    }

    await followFirstReleases(artifacts)
    // Last chance for a variant's reuse to be wrong: a correction may have
    // regenerated a part since the BOM gate, and that part is no longer the
    // source design's part. Before the check below, which has to see the items
    // the run will really use.
    const isVariant = reconcileVariant(artifacts) !== null
    const target = await authorizeMaterialization(
      session,
      artifacts,
      plan,
      actor,
      [
        ...(requirementsToCreate(artifacts).length > 0 ? ['Requirement'] : []),
        ...(instructionsToCreate(artifacts).length > 0
          ? ['WorkInstruction']
          : []),
      ],
    )

    // Claim the journal: 409 if another run is mid-flight; otherwise this
    // run owns it, carrying any previous failed run's completed steps so we
    // resume rather than duplicate. Each step below persists its outcome
    // into the journal the moment it succeeds — the journal write is the
    // commit point, so a crash leaves at most one step unaccounted for: the
    // one that landed in the database but never reached the journal.
    //
    // A resumed run reconciles that step instead of repeating it. Every
    // create looks for its own previous output first — items and the ECO by
    // the `materializationKey` marker stamped into their attributes, the
    // design by its session-derived code, the ECO's workflow by its
    // instance — and BOM edges absorb AlreadyExistsError. `resumed` gates
    // all of it, so a first run pays for none of those lookups.
    const { journal, resumed } =
      await DesignSessionService.claimMaterialization(session.id)
    const saveJournal = () =>
      DesignSessionService.saveMaterializationJournal(session.id, journal)

    try {
      // Another run may have made a design between the check and the claim.
      const claimed = await targetDesign(
        session,
        plan,
        resumed ? journal : null,
      )
      if (claimed?.id !== target?.id) {
        throw new ConflictError(
          'Another run of this session has just changed what it writes to. Materialize again to continue from there.',
          { sessionId: session.id },
        )
      }
      // Persisted, so the workspace shows what was built.
      if (isVariant) {
        await DesignSessionService.updateArtifacts(session.id, artifacts)
      }
      return await this.executeWithJournal(
        session,
        userId,
        plan,
        target,
        journal,
        resumed,
        saveJournal,
      )
    } catch (error) {
      journal.status = 'failed'
      await saveJournal()
      throw error
    }
  }

  /**
   * Merge the materialization result into the session's *current* artifacts.
   *
   * Not `session.artifacts`: that is the snapshot execute() was handed, and
   * materialization runs for minutes. Writing it back wholesale discarded
   * every review edit — an item comment, a BOM tweak — that landed through
   * the PATCH route while items were being created. Re-reading and writing
   * under the version the re-read saw keeps both, and turns a lost race into
   * a retry rather than a silent overwrite.
   *
   * One retry: the only writers that can race this are the review PATCH
   * route and the stage generators, and losing the compare-and-set twice in
   * the milliseconds between read and write means a client is hammering the
   * session. A second loss surfaces as the ConflictError it is.
   */
  private static async saveMaterializationResult(
    sessionId: string,
    result: MaterializationResult,
  ): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await DesignSessionService.getById(sessionId)
      if (!fresh?.artifacts) return

      try {
        await DesignSessionService.updateArtifacts(
          sessionId,
          { ...fresh.artifacts, materializationResult: result },
          fresh.artifactsVersion,
        )
        return
      } catch (error) {
        if (!(error instanceof ConflictError) || attempt > 0) throw error
      }
    }
  }

  private static async executeWithJournal(
    session: DesignSession,
    userId: string,
    plan: MaterializationPlan,
    target: TargetDesign | null,
    journal: MaterializationJournal,
    resumed: boolean,
    saveJournal: () => Promise<void>,
  ): Promise<MaterializationResult> {
    const artifacts = session.artifacts
    if (!artifacts?.bom) {
      throw new ValidationError('No BOM to materialize')
    }
    const bom = artifacts.bom
    const tempIdToItemId = new Map<string, string>()
    const sharedItems: NonNullable<MaterializationResult['sharedItems']> = []
    const tempIdToItemNumber = new Map<string, string>()
    const createdItems: MaterializationResult['createdItems'] = []
    let bomRelationshipsCreated = 0

    // Step 1: The design this run was authorized for, or a new one. Journaled,
    // so a resumed run goes on in the design the failed one made.
    const { id: designId, name: designName } =
      target ??
      (await DesignService.create(
        {
          name: plan.newDesignName ?? 'Collaborative Design',
          code: sessionDesignCode(session.id),
          programId: session.programId,
          designType: 'Engineering',
        },
        userId,
      ))
    if (!plan.targetDesignId && journal.designId !== designId) {
      journal.designId = designId
      journal.designName = designName
      await saveJournal()
    }

    // Step 1b: For a released (branch-protected) design, create an ECO and a
    // branch to hold the new items. They are created on that branch as 'added'
    // working copies and released with revision letters when the ECO merges.
    let changeOrderId: string | undefined = journal.ecoId
    let changeOrderNumber: string | undefined = journal.ecoNumber
    let changeOrderBranchId: string | null = journal.ecoBranchId ?? null
    if (plan.mode === 'eco_required' && !changeOrderBranchId) {
      // Through `ChangeOrderService.create`, the one door for change orders:
      // it links the design, creates the branch and starts the workflow as
      // one creation, and rolls the change order back if any of them fails.
      // A resumed run finds the change order by its materialization key
      // rather than making a second one; because creation and workflow start
      // are one step now, a journaled `ecoId` implies a running instance and
      // there is no separate start to journal or to guard against repeating.
      if (!changeOrderId) {
        const changeOrderKey = materializationKey(
          session.id,
          CHANGE_ORDER_TEMP_ID,
        )
        const orphan = resumed
          ? await findByMaterializationKey(changeOrderKey, designId)
          : null
        if (orphan) {
          changeOrderId = orphan.itemId
          changeOrderNumber = orphan.itemNumber
        } else {
          const changeOrder = await ChangeOrderService.create(
            {
              name:
                plan.ecoName ?? `ECO for ${session.title ?? 'Design Session'}`,
              revision: '-',
              itemType: 'ChangeOrder',
              changeType: MATERIALIZATION_CHANGE_TYPE,
              priority: 'medium',
              reasonForChange: `Materialized from collaborative design session ${session.id}`,
              attributes: { [MATERIALIZATION_KEY]: changeOrderKey },
            },
            [designId],
            userId,
            { bypassBranchProtection: true },
          )
          changeOrderId = changeOrder.id ?? undefined
          changeOrderNumber = changeOrder.itemNumber ?? undefined
        }
        if (!changeOrderId) {
          throw new ValidationError('Failed to create ECO for materialization')
        }
        journal.ecoId = changeOrderId
        journal.ecoNumber = changeOrderNumber
        journal.ecoWorkflowStarted = true
        await saveJournal()
      }

      // The branch for this design was made by `create`; addDesign is
      // idempotent (an existing association returns early), so re-running a
      // resumed materialization is safe.
      await ChangeOrderService.addDesign(changeOrderId, designId, userId)

      const ecoDesigns =
        await ChangeOrderService.getChangeOrderDesigns(changeOrderId)
      changeOrderBranchId =
        ecoDesigns.find((d) => d.designId === designId)?.branchId ?? null
      if (!changeOrderBranchId) {
        throw new ValidationError(
          'Failed to create ECO branch for materialization',
        )
      }
      journal.ecoBranchId = changeOrderBranchId
      await saveJournal()
    }

    // Where the run works, and what it holds open there.
    const context: EditContext = {
      designId,
      branchId: changeOrderBranchId ?? undefined,
    }
    const edits = new SystemEdits(context, userId)
    // What this run created. Everything else was there before it, including
    // what a failed run of the same session created.
    const createdNow = new Map<string, JudgedContent>()

    // Create a requirement or part, either directly on main (create/add modes)
    // or on the ECO branch (eco_required). On the ECO branch the item is an
    // 'added' working copy, and creating it there is what lists it on the ECO
    // with the 'release' change action, so it appears in the Affected Items
    // tab for review (see `createItemUnjournaled`).
    const createItem = async (
      tempId: string,
      type: 'Requirement' | 'Part' | 'WorkInstruction',
      data: BaseItem,
    ): Promise<{ itemId: string; itemNumber: string }> => {
      // Already journaled: the previous run created (and, on the ECO path,
      // registered) this item — reuse it rather than minting a duplicate.
      const done = journal.items[tempId]
      if (done) {
        return { itemId: done.itemId, itemNumber: done.itemNumber }
      }

      // Not journaled is ambiguous on a resumed run: either this item was
      // never created, or the previous run crashed in the window between its
      // create and its journal write. The marker settles it, and adopting is
      // not tidiness — a second create mints a second item number, so the
      // user ends up with two parts where the BOM edges hang off the one
      // they were never shown.
      //
      // An adopted item needs nothing done about the ECO's affected items:
      // the create that made it wrote that row in the same transaction (see
      // below), so an orphan that exists on the branch is already listed.
      const orphan = resumed
        ? await findByMaterializationKey(
            materializationKey(session.id, tempId),
            designId,
          )
        : null

      let itemId: string
      let itemNumber: string
      if (orphan) {
        itemId = orphan.itemId
        itemNumber = orphan.itemNumber
      } else {
        const item = await createItemUnjournaled(type, data)
        itemId = item.id ?? ''
        itemNumber = item.itemNumber ?? ''
        createdNow.set(itemId, {
          item: item as PersistedItem,
          branch: changeOrderBranchId
            ? { branchId: changeOrderBranchId }
            : null,
        })
      }

      journal.items[tempId] = {
        itemId,
        itemNumber,
        itemType: type,
        name: data.name ?? '',
      }
      await saveJournal()
      return { itemId, itemNumber }
    }

    const createItemUnjournaled = async (
      type: 'Requirement' | 'Part' | 'WorkInstruction',
      data: BaseItem,
    ): Promise<BaseItem> => {
      if (changeOrderBranchId) {
        // Creating on a change order's branch also lists the item on that
        // change order: `ItemService.createOnBranch` writes the affected-item
        // row, with the 'release' action whatever the type's lifecycle, in
        // the transaction that creates the item. An item therefore cannot be
        // on the branch without the row reviewers see, and the merge refuses
        // branch content the list omits — so there is nothing to register
        // here. A second `addAffectedItem` only ever met the duplicate guard.
        const { item } = await ItemService.createOnBranch(
          type,
          data,
          changeOrderBranchId,
          `Materialized ${type} ${data.name ?? ''}`.trim(),
          userId,
        )
        return item
      }
      return ItemService.create(type, data, userId)
    }

    // Step 2: Create requirements in Draft state (on main, or on the ECO branch)
    // Map design engine enums → PLM Requirement schema enums
    const priorityMap: Record<string, string> = {
      critical: 'MustHave',
      high: 'ShouldHave',
      medium: 'CouldHave',
      low: 'WontHave',
    }
    const typeMap: Record<string, string> = {
      Functional: 'Functional',
      Performance: 'Performance',
      Interface: 'Non-Functional',
      Constraint: 'Non-Functional',
      Other: 'Business',
    }

    for (const req of requirementsToCreate(artifacts)) {
      const { itemId, itemNumber } = await createItem(
        req.tempId,
        'Requirement',
        {
          name: req.name,
          revision: '-',
          itemType: 'Requirement',
          state: plan.initialState,
          description: req.description,
          type: typeMap[req.requirementType] ?? 'Functional',
          priority: priorityMap[req.priority] ?? 'CouldHave',
          verificationMethod: req.verificationMethod,
          designId,
          attributes: {
            [MATERIALIZATION_KEY]: materializationKey(session.id, req.tempId),
          },
        } as BaseItem,
      )

      tempIdToItemId.set(req.tempId, itemId)
      tempIdToItemNumber.set(req.tempId, itemNumber)

      createdItems.push({
        tempId: req.tempId,
        itemId,
        itemNumber,
        itemType: 'Requirement',
        name: req.name,
      })
    }

    // A reused part that belongs to another design. PLM lets a BOM line
    // point only into its own design or a library, so such a part is pulled
    // in the way the structure editor's "Use Existing" does it: as a usage —
    // an item in this design, under the same number, that names the original
    // as its definition. The whole subtree comes with it, lines included.
    //
    // Idempotent by lookup rather than by journal: a usage of that definition
    // already in this design is the one to use, whether an earlier line of
    // this BOM, another subtree or a failed run put it there.
    const pullIn = async (node: BomNodeDraft): Promise<string> => {
      const definitionId = reusedItemId(node)
      let usage = await visibleUsage(definitionId, context)
      if (!usage) {
        await UsageService.createUsageSubtree(
          {
            rootItemId: definitionId,
            targetDesignId: designId,
            ...(changeOrderBranchId ? { branchId: changeOrderBranchId } : {}),
          },
          userId,
          {
            authorize: async (subtree) => {
              await requireItemsAccess(
                userId,
                subtree.map((item) => item.id),
              )
            },
          },
        )
        usage = await visibleUsage(definitionId, context)
      }
      if (!usage) {
        throw new ValidationError(
          `Could not bring "${node.name}" into the design as a shared part`,
        )
      }
      // Record the node and everything beneath it: the subtree's usages are
      // what the work instructions of the assemblies above refer to.
      const record = async (n: BomNodeDraft, known?: typeof usage) => {
        const found =
          known ??
          (n.existingItemId
            ? await visibleUsage(n.existingItemId, context)
            : undefined)
        if (found) {
          tempIdToItemId.set(n.tempId, found.id)
          tempIdToItemNumber.set(n.tempId, found.itemNumber)
          sharedItems.push({
            tempId: n.tempId,
            itemId: found.id,
            itemNumber: found.itemNumber,
            name: n.name,
            definitionItemId: reusedItemId(n),
          })
        }
        for (const child of n.children) await record(child)
      }
      await record(node, usage)
      return usage.id
    }

    // An item this run did not create, as the design has it now. Found again by
    // its master: the id at hand may be one a failed run wrote down, or a
    // version that has been released since.
    const currentVersion = async (itemId: string): Promise<ItemRow> => {
      const named = await itemRow(itemId)
      const visible = await visibleItemsByMaster(context, [named.masterId])
      const current = visible.get(named.masterId)
      if (!current) {
        throw new ValidationError(
          `${named.itemNumber} is no longer in this design, so nothing can be added to it`,
        )
      }
      return current
    }

    // Add a line to an assembly this run did not create, and say which version
    // of it now carries the line.
    const addLineToExisting = async (
      parentId: string,
      childId: string,
      line: { quantity: string; findNumber?: number },
    ): Promise<string> => {
      const parent = await currentVersion(parentId)
      const child = await itemRow(childId)
      if (await listsBomLine(parent.id, child.masterId)) return parent.id
      const opened = await edits.open(parent)
      await ItemService.addRelationship(opened.id, childId, 'BOM', userId, line)
      return opened.id
    }

    // Step 3: Create parts depth-first (leaves before parents for BOM relationships)
    async function createPartNode(
      node: BomNodeDraft,
      parentNode?: BomNodeDraft,
    ): Promise<string> {
      const reused = node.isNew
        ? null
        : await resolveReusedPart(
            node,
            await itemRow(reusedItemId(node)),
            context,
          )
      if (reused?.origin === 'foreign') return pullIn(node)
      if (reused?.origin === 'library') {
        // Used as it stands: what the BOM shows beneath it is already there
        const record = (n: BomNodeDraft) => {
          if (!n.isNew) tempIdToItemId.set(n.tempId, reusedItemId(n))
          n.children.forEach(record)
        }
        record(node)
        return reused.item.id
      }

      // Create children first
      const childItemIds: Array<{
        tempId: string
        itemId: string
        quantity: number
        findNumber?: number
      }> = []

      for (const child of node.children) {
        const childId = await createPartNode(child, node)
        childItemIds.push({
          tempId: child.tempId,
          itemId: childId,
          quantity: child.quantity,
          findNumber: child.findNumber,
        })
      }

      // Create or use existing item
      let itemId: string

      if (!reused) {
        // Snapshot catalog specs into item attributes if catalogComponentId is
        // present. `items.attributes` is a JSON document, so these go in as
        // nested objects. They were briefly written as JSON *text* instead,
        // because `baseItemSchema` then narrowed the map to
        // `Record<string, string>` and rejected the objects outright — a
        // catalog-backed or mechanism node failed materialization rather than
        // merely losing its metadata. The schema was widened to match the
        // column; nothing needs encoding here any more.
        //
        // Rows written during that window still hold the string form. Nothing
        // reads either key back, so there is no decoder to keep honest and no
        // backfill was run - the first reader has to accept both shapes, or
        // convert them first.
        const attributes: Record<string, unknown> = {}
        let cost: string | undefined

        if (node.catalogComponentId) {
          try {
            const catalogEntry = await CatalogService.getById(
              node.catalogComponentId,
            )
            // Through `toJsonValue`: a snapshot is stored as JSON and the item
            // schema accepts only JSON values. `selectedStockSize` is undefined
            // for everything that is not raw stock, and `undefined` is not a
            // JSON value — so every BOM with a catalog-matched purchased part
            // (which is most of them) failed materialization with a bare
            // "Validation failed" on `attributes.catalogSnapshot`.
            attributes.catalogSnapshot = toJsonValue({
              catalogComponentId: catalogEntry.id,
              name: catalogEntry.name,
              dimensions: catalogEntry.dimensions,
              mountingFeatures: catalogEntry.mountingFeatures,
              electrical: catalogEntry.electrical,
              specs: catalogEntry.specs,
              suppliers: catalogEntry.suppliers,
              designNotes: catalogEntry.designNotes,
              selectedStockSize: node.selectedStockSize,
              snapshotDate: new Date().toISOString(),
            })
            // Extract cost from first supplier. `parts.cost` is a decimal
            // column, which Drizzle and `partSchema` both take as a string.
            const primarySupplier = catalogEntry.suppliers[0]
            if (primarySupplier?.approximatePrice) {
              cost = String(primarySupplier.approximatePrice)
            }
          } catch {
            // Catalog entry may have been deleted — proceed without snapshot
          }
        }

        // Store mechanism metadata if this node is part of a mechanism template
        if (parentNode?.mechanismTemplate) {
          const roleMapping = parentNode.mechanismTemplate.partMapping.find(
            (m) => m.tempId === node.tempId,
          )
          if (roleMapping) {
            attributes.mechanismMetadata = toJsonValue({
              mechanismType: parentNode.mechanismTemplate.mechanismType,
              role: roleMapping.role,
              parameters: parentNode.mechanismTemplate.parameters,
              parentAssemblyTempId: parentNode.tempId,
            })
          }
        }

        const created = await createItem(node.tempId, 'Part', {
          name: node.name,
          revision: '-',
          itemType: 'Part',
          state: plan.initialState,
          partType: node.partType,
          material: node.material,
          designId,
          attributes: {
            ...attributes,
            [MATERIALIZATION_KEY]: materializationKey(session.id, node.tempId),
          },
          ...(cost !== undefined ? { cost } : {}),
        } as BaseItem)

        itemId = created.itemId
        const itemNumber = created.itemNumber
        tempIdToItemId.set(node.tempId, itemId)
        tempIdToItemNumber.set(node.tempId, itemNumber)

        createdItems.push({
          tempId: node.tempId,
          itemId,
          itemNumber,
          itemType: 'Part',
          name: node.name,
        })
      } else {
        itemId = reused.item.id
        tempIdToItemId.set(node.tempId, itemId)
      }

      // Create BOM relationships. Only an assembly this run created is its
      // own to assemble past the per-user edit gate. Each landed edge is
      // journaled by its tempId pair; on resume a journaled pair is skipped,
      // and an edge that landed in the crash window before its journal write
      // is found already there — equally done, so both count toward the total.
      for (const child of childItemIds) {
        const pairKey = `${node.tempId}->${child.tempId}`
        if (!journal.relationships.includes(pairKey)) {
          const line = {
            quantity: String(child.quantity),
            findNumber: child.findNumber,
          }
          const created = createdNow.get(itemId)
          if (created) {
            try {
              await ItemService.addRelationship(
                itemId,
                child.itemId,
                'BOM',
                userId,
                line,
                { created },
              )
            } catch (error) {
              if (!(error instanceof AlreadyExistsError)) throw error
            }
          } else {
            itemId = await addLineToExisting(itemId, child.itemId, line)
            tempIdToItemId.set(node.tempId, itemId)
          }
          journal.relationships.push(pairKey)
          await saveJournal()
        }
        bomRelationshipsCreated++
      }

      return itemId
    }

    // Step 4: Attach what the session generated before it had items — part
    // and assembly STEPs today — to the items just created, on the branch
    // they were created on. Before the session is marked complete, because
    // that clears the journal: a failure here must leave a resumable run, not
    // a finished session whose items have no geometry. Not journaled itself;
    // each staged row records its own attachment (see `attachToItems`).
    const filesBranchId = await resolveSessionBranchId({
      designId,
      ecoId: changeOrderId,
    })
    if (!filesBranchId) {
      throw new ValidationError(
        'Could not resolve the branch to attach generated files on',
      )
    }
    const newlyAttached: Array<{
      vaultFileId: string
      itemId: string
      fileName: string
    }> = []
    const attachFiles = async (): Promise<number> => {
      const itemIds = new Map(createdItems.map((i) => [i.tempId, i.itemId]))
      // An item an earlier run created is by now an item like any other, and
      // takes a file as it would take a line. This run's own is not asked
      // about, and has to be still as it was created
      const judged = new Map<string, JudgedContent>()
      const staged = await DesignSessionFileService.listForSession(session.id)
      for (const { nodeTempId, materializedVaultFileId } of staged) {
        const itemId = nodeTempId ? itemIds.get(nodeTempId) : undefined
        if (!nodeTempId || !itemId || materializedVaultFileId) continue
        const created = createdNow.get(itemId)
        if (created) {
          judged.set(itemId, created)
          continue
        }
        const opened = await edits.open(await currentVersion(itemId))
        judged.set(opened.id, {
          item: opened,
          branch: await ItemService.requireContentEditable(opened, userId),
        })
        itemIds.set(nodeTempId, opened.id)
      }
      return DesignSessionFileService.attachToItems({
        sessionId: session.id,
        artifacts,
        tempIdToItemId: itemIds,
        judged,
        branchId: filesBranchId,
        userId,
        onAttached: (file) => newlyAttached.push(file),
      })
    }

    let attachedFiles: number
    try {
      await createPartNode(bom.rootAssembly)
      attachedFiles = await attachFiles()
    } finally {
      await edits.close()
    }

    // A STEP is not something the item page can show: the viewer reads the
    // GLB/STL the CAD converter derives from it. An upload queues that
    // conversion; so must this, or every generated part arrives with
    // geometry nobody can look at. Best effort — an item with only its STEP
    // is complete, and the conversion can be asked for from its page.
    await queueViewables(newlyAttached, filesBranchId, userId)

    // Step 4b: The work instructions the session drafted, now that the parts
    // they build exist. Each becomes a WorkInstruction item whose output part
    // is the node it builds. Work instructions are free-lifecycle and never
    // branch-protected, so they are created on main even when the parts went
    // onto a change order's branch. One that cannot be created is reported,
    // not fatal: the design is whole without it.
    const workInstructionOutcome = {
      created: 0,
      failed: [] as Array<{ name: string; reason: string }>,
    }
    for (const draft of instructionsToCreate(artifacts)) {
      const outputPartId = tempIdToItemId.get(draft.outputTempId)
      if (!outputPartId) {
        workInstructionOutcome.failed.push({
          name: draft.name,
          reason: 'the part it builds was not created',
        })
        continue
      }
      try {
        const key = `wi:${draft.id}`
        const journaled = journal.items[key]
        let instructionId = journaled?.itemId
        let instructionNumber = journaled?.itemNumber ?? ''
        if (!instructionId) {
          const orphan = resumed
            ? await findByMaterializationKey(
                materializationKey(session.id, key),
                designId,
              )
            : null
          const item =
            orphan ??
            (await ItemService.create(
              'WorkInstruction',
              {
                name: draft.name,
                revision: '-',
                itemType: 'WorkInstruction',
                designId,
                description: draft.description,
                estimatedTime: draft.estimatedTimeMin,
                difficulty: draft.difficulty,
                safetyNotes: draft.safetyNotes,
                requiredTools: draft.requiredTools,
                outputPartId,
                attributes: {
                  [MATERIALIZATION_KEY]: materializationKey(session.id, key),
                },
              } as BaseItem,
              userId,
            ))
          instructionId = orphan ? orphan.itemId : (item as BaseItem).id
          instructionNumber = item.itemNumber ?? ''
          if (!instructionId) throw new Error('the item was not created')
          journal.items[key] = {
            itemId: instructionId,
            itemNumber: instructionNumber,
            itemType: 'WorkInstruction',
            name: draft.name,
          }
          await saveJournal()
        }
        await writeInstructionContent(
          instructionId,
          draft,
          (tempId) => tempIdToItemId.get(tempId),
          userId,
        )
        createdItems.push({
          tempId: key,
          itemId: instructionId,
          itemNumber: instructionNumber,
          itemType: 'WorkInstruction',
          name: draft.name,
        })
        workInstructionOutcome.created++
      } catch (error) {
        serviceLogger.warn(
          { err: error, sessionId: session.id, instruction: draft.name },
          'Could not materialize a drafted work instruction',
        )
        workInstructionOutcome.failed.push({
          name: draft.name,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    // Step 5: Update session and save materialization result to artifacts
    await DesignSessionService.setMaterializedDesign(
      session.id,
      designId,
      nextStageAfter('materialization', artifacts),
    )

    const result: MaterializationResult = {
      mode: plan.mode,
      designId,
      designName,
      initialState: plan.initialState,
      ...(changeOrderId ? { ecoId: changeOrderId } : {}),
      ...(changeOrderNumber ? { ecoNumber: changeOrderNumber } : {}),
      createdItems,
      ...(sharedItems.length > 0 ? { sharedItems } : {}),
      bomRelationshipsCreated,
      attachedFiles,
      ...(workInstructionOutcome.created > 0 ||
      workInstructionOutcome.failed.length > 0
        ? { workInstructions: workInstructionOutcome }
        : {}),
    }

    // Save the result into artifacts: it is what the workspace shows, and
    // what marks the session as materialized for every later decision.
    await this.saveMaterializationResult(session.id, result)

    return result
  }
}

const STEP_FILE = /\.(step|stp)$/i

/** Queue the viewer derivatives of each newly attached STEP. */
async function queueViewables(
  files: ReadonlyArray<{
    vaultFileId: string
    itemId: string
    fileName: string
  }>,
  branchId: string,
  userId: string,
): Promise<void> {
  const steps = files.filter((file) => STEP_FILE.test(file.fileName))
  if (steps.length === 0) return
  // A deployment with no converter (CAD_CONVERTER=off) keeps the STEPs it
  // just attached and simply has no viewer derivatives: queueing them would
  // leave one job per part sitting 'queued' with nothing to consume it.
  if (cadConverterModeFromEnv() === 'off') {
    serviceLogger.info(
      { files: steps.length },
      'CAD conversion is off; not queueing viewables for the generated STEPs',
    )
    return
  }
  const { JobService } = await import('@/jobs/JobService')
  const outputFormats = cadJobOutputFormats(configuredCadOutputFormats(), false)
  let failed = 0
  for (const file of steps) {
    try {
      await JobService.submit(
        'conversion.cad.step-to-stl',
        {
          vaultFileId: file.vaultFileId,
          itemId: file.itemId,
          outputBranchId: branchId,
          outputFormats,
          meshQuality: 'standard',
          decompose: false,
          userId,
        },
        userId,
        { itemId: file.itemId },
      )
    } catch (error) {
      failed++
      if (failed === 1) {
        serviceLogger.warn(
          { err: error, itemId: file.itemId },
          'Could not queue the viewable conversion of a generated STEP',
        )
      }
    }
  }
}

/** Whether this deployment can hold the procedures a session wrote. */
function workInstructionsAvailable(): boolean {
  return (
    isItemTypeAvailable('WorkInstruction') &&
    instructionContentWriter() !== undefined
  )
}

/**
 * Write a drafted instruction's operations, steps and part attachments onto
 * its item. A no-op when the item already has steps: a resumed run that
 * created the item and its content must not write the content twice, and one
 * that created only the item must still write it.
 */
async function writeInstructionContent(
  workInstructionId: string,
  draft: WorkInstructionDraft,
  itemIdOf: (tempId: string) => string | undefined,
  userId: string,
): Promise<void> {
  const write = instructionContentWriter()
  if (!write) {
    throw new Error(
      'No work-instruction content writer is registered on this deployment',
    )
  }
  await write(
    workInstructionId,
    {
      operations: buildOperations(draft, itemIdOf, () => crypto.randomUUID()),
      // So a change to any of them raises a change alert on the instruction.
      handledPartIds: [
        ...new Set(
          involvedTempIds(draft)
            .map(itemIdOf)
            .filter((id): id is string => !!id),
        ),
      ],
    },
    userId,
  )
}
