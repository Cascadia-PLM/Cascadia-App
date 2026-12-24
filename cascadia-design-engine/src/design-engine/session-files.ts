// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Session-staged files: what a session generates before it has items.
 *
 * The workers write `design_session_files` rows (see the table's comment in
 * `db/schema/design-engine.ts`); this module is everything the engine does
 * with them afterwards — attach them to the items materialization creates,
 * and give a fork rows of its own.
 */

import { and, asc, eq, isNull } from 'drizzle-orm'
import type { FileCategory } from '@cascadia/commons/vault/file-categories'
import type { DesignSessionFile } from '@/db/schema/design-engine'
import type { BomNodeDraft, DesignArtifacts } from './types'
import type { TransactionClient } from '@/db'
import type { JudgedContent } from '@/items/hold-content'
import { db } from '@/db'
import { designSessionFiles } from '@/db/schema/design-engine'
import { vaultFiles } from '@/db/schema/vault'
import { holdContent } from '@/items/hold-content'

/** The kinds the CAD and assembly stages write. */
export const PART_STEP_KIND = 'part_step'
export const ASSEMBLY_STEP_KIND = 'assembly_step'

/**
 * Vault category for each staged kind. Geometry and native design data are
 * CAD models; what is derived from them is filed as what it is for.
 */
const KIND_CATEGORY: Record<string, FileCategory> = {
  part_step: 'cad_model',
  assembly_step: 'cad_model',
  board_step: 'cad_model',
  schematic: 'cad_model',
  pcb: 'cad_model',
  netlist: 'reference',
  ecad_plot: 'drawing',
  simulation_report: 'analysis',
  render: 'reference',
  firmware_source: 'other',
  firmware_binary: 'other',
}

export function categoryForKind(kind: string): FileCategory {
  return KIND_CATEGORY[kind] ?? 'other'
}

/** Every file id the BOM names as a node's current geometry. */
export function referencedFileIds(artifacts: DesignArtifacts): Set<string> {
  const ids = new Set<string>()
  const walk = (node: BomNodeDraft) => {
    if (node.cadGeneration?.stepFileKey) {
      ids.add(node.cadGeneration.stepFileKey)
    }
    if (node.assemblyComposition?.assemblyStepFileKey) {
      ids.add(node.assemblyComposition.assemblyStepFileKey)
    }
    node.children.forEach(walk)
  }
  if (artifacts.bom) walk(artifacts.bom.rootAssembly)
  for (const slot of fileSlots(artifacts)) {
    const id = slot.get()
    if (id) ids.add(id)
  }
  return ids
}

/**
 * Every place outside the BOM where the artifacts name a staged file: a
 * board's design files, a firmware unit's outputs, a check's report.
 */
function fileSlots(
  artifacts: DesignArtifacts,
): Array<{ get: () => string | undefined; set: (id: string) => void }> {
  const slots: Array<{
    get: () => string | undefined
    set: (id: string) => void
  }> = []
  const each = <T extends Record<string, string | undefined>>(holder: T) => {
    for (const key of Object.keys(holder) as Array<keyof T>) {
      slots.push({
        get: () => holder[key],
        set: (id) => {
          holder[key] = id as T[keyof T]
        },
      })
    }
  }
  for (const board of artifacts.electronics?.boards ?? []) {
    if (board.files) each(board.files)
  }
  for (const unit of artifacts.firmware?.units ?? []) {
    if (unit.artifactFiles) each(unit.artifactFiles)
  }
  for (const check of artifacts.simulation?.checks ?? []) {
    slots.push({
      get: () => check.reportFileId,
      set: (id) => {
        check.reportFileId = id
      },
    })
  }
  return slots
}

/**
 * Point every file key in a BOM at its counterpart in `idMap`, in place.
 * Keys with no counterpart (a vault file, on a session materialized under the
 * old order) are left as they are.
 */
export function rekeyFileIds(
  artifacts: DesignArtifacts,
  idMap: ReadonlyMap<string, string>,
): void {
  const walk = (node: BomNodeDraft) => {
    const step = node.cadGeneration?.stepFileKey
    if (node.cadGeneration && step) {
      node.cadGeneration.stepFileKey = idMap.get(step) ?? step
    }
    const assembly = node.assemblyComposition?.assemblyStepFileKey
    if (node.assemblyComposition && assembly) {
      node.assemblyComposition.assemblyStepFileKey =
        idMap.get(assembly) ?? assembly
    }
    node.children.forEach(walk)
  }
  if (artifacts.bom) walk(artifacts.bom.rootAssembly)
  for (const slot of fileSlots(artifacts)) {
    const id = slot.get()
    const mapped = id ? idMap.get(id) : undefined
    if (mapped) slot.set(mapped)
  }
}

export class DesignSessionFileService {
  /** One staged file of a session, or undefined if it is not that session's. */
  static async getForSession(
    sessionId: string,
    fileId: string,
  ): Promise<DesignSessionFile | undefined> {
    const rows = await db
      .select()
      .from(designSessionFiles)
      .where(
        and(
          eq(designSessionFiles.id, fileId),
          eq(designSessionFiles.sessionId, sessionId),
        ),
      )
      .limit(1)
    return rows[0]
  }

  static async listForSession(
    sessionId: string,
  ): Promise<Array<DesignSessionFile>> {
    return db
      .select()
      .from(designSessionFiles)
      .where(eq(designSessionFiles.sessionId, sessionId))
      .orderBy(asc(designSessionFiles.createdAt))
  }

  /**
   * Attach a session's staged files to the items materialization created,
   * returning how many of them are attached once it is done.
   *
   * A staged row is attached when its node became an item in this
   * materialization and the artifacts still name it as current (see
   * `referencedFileIds`). Files for nodes that reuse an existing item stay
   * staged: this run did not create that item and has no working copy of it
   * on the branch to hang a file on.
   *
   * The vault row points at the bytes the worker already stored — nothing is
   * copied — with the column values the Python `insert_vault_file` writes, so
   * a file attached here is indistinguishable from one a worker attached
   * under the old order.
   *
   * Exactly once, across resumed runs: the staged row's
   * `materializedVaultFileId` is the record that it was attached, and it is
   * written in the same transaction as the vault row, under a row lock taken
   * on "not yet attached". A run that died between two files resumes at the
   * second; two runs racing over one file cannot both insert.
   */
  static async attachToItems(args: {
    sessionId: string
    artifacts: DesignArtifacts
    /** tempId → item id, for the items this materialization created. */
    tempIdToItemId: ReadonlyMap<string, string>
    /**
     * The items as this run created them, or, of an earlier run's, as the
     * edit gate judged them. By id; each is held for its file (see
     * `holdContent`).
     */
    judged?: ReadonlyMap<string, JudgedContent>
    branchId: string
    userId: string
    /** Told of each file this call attached (not ones attached before). */
    onAttached?: (file: {
      vaultFileId: string
      itemId: string
      fileName: string
    }) => void
  }): Promise<number> {
    const { sessionId, artifacts, tempIdToItemId, branchId, userId } = args
    const referenced = referencedFileIds(artifacts)

    const staged = await this.listForSession(sessionId)
    let attached = 0

    for (const file of staged) {
      const itemId = file.nodeTempId
        ? tempIdToItemId.get(file.nodeTempId)
        : undefined
      if (!itemId) continue
      // Only what the artifacts name as current. Every authoring stage
      // stages a new row per attempt and leaves the old ones — a regenerated
      // part, a board revised three times, a gate reopened — so attaching
      // every row would give an item each STEP, schematic and build the
      // session ever tried for it.
      if (!referenced.has(file.id)) continue

      if (file.materializedVaultFileId) {
        attached++
        continue
      }

      const vaultFileId = crypto.randomUUID()
      const wrote = await db.transaction(async (tx) => {
        await holdContent(tx, [args.judged?.get(itemId)])
        const [unattached] = await tx
          .select({ id: designSessionFiles.id })
          .from(designSessionFiles)
          .where(
            and(
              eq(designSessionFiles.id, file.id),
              isNull(designSessionFiles.materializedVaultFileId),
            ),
          )
          .for('update')
        // Another run attached it between the listing and this lock.
        if (!unattached) return false

        const category = categoryForKind(file.kind)
        await tx.insert(vaultFiles).values({
          id: vaultFileId,
          itemId,
          branchId,
          fileName: file.fileName,
          originalFileName: file.fileName,
          fileSize: file.fileSize,
          mimeType: file.mimeType,
          fileHash: file.fileHash,
          storageType: 'local',
          storagePath: file.storagePath,
          fileVersion: 1,
          isLatestVersion: true,
          uploadedBy: userId,
          fileCategory: category,
          // The producer's facts go where the workers put them for a CAD
          // file — the column is declared narrower than what they have
          // always written into it — and into the general metadata column
          // for everything else.
          ...(category === 'cad_model'
            ? {
                cadMetadata: file.metadata as
                  (typeof vaultFiles.$inferInsert)['cadMetadata'] | null,
              }
            : { metadata: file.metadata }),
        })
        await tx
          .update(designSessionFiles)
          .set({ materializedVaultFileId: vaultFileId })
          .where(eq(designSessionFiles.id, file.id))
        return true
      })
      if (wrote) {
        args.onAttached?.({ vaultFileId, itemId, fileName: file.fileName })
      }
      attached++
    }

    return attached
  }

  /**
   * Give a fork its own rows for the source's staged files, returning the
   * source id → fork id mapping so the fork's artifacts can be re-keyed.
   *
   * Rows, not bytes: both sessions' rows name the same stored file, which is
   * immutable. What must not be shared is the row, because the row is what
   * materialization claims — one session attaching "its" file would mark it
   * attached for the other, whose items would then never receive it.
   *
   * The copies start unattached whatever the source's rows say: a fork is
   * never materialized by its source's run.
   */
  static async copyToSession(
    fromSessionId: string,
    toSessionId: string,
    tx?: TransactionClient,
  ): Promise<Map<string, string>> {
    const client = tx ?? db
    const rows = await client
      .select()
      .from(designSessionFiles)
      .where(eq(designSessionFiles.sessionId, fromSessionId))

    const copies = rows.map((row) => ({
      sourceId: row.id,
      values: {
        id: crypto.randomUUID(),
        sessionId: toSessionId,
        nodeTempId: row.nodeTempId,
        kind: row.kind,
        fileName: row.fileName,
        mimeType: row.mimeType,
        fileSize: row.fileSize,
        fileHash: row.fileHash,
        storagePath: row.storagePath,
        metadata: row.metadata,
        createdAt: row.createdAt,
      },
    }))
    if (copies.length > 0) {
      await client
        .insert(designSessionFiles)
        .values(copies.map((c) => c.values))
    }
    return new Map(copies.map((c) => [c.sourceId, c.values.id]))
  }
}
