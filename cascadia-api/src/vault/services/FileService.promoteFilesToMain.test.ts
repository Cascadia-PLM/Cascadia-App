// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * FileService.promoteFilesToMain — the ECO release head.
 *
 * Data-integrity gate (change-order release / versioning). A released item
 * could show the same drawing twice, both rows marked latest: the branch
 * working copy holds the main head it was copied from **and** a newer branch
 * upload, so promotion demoted nothing and made both branchless-latest. Which
 * bytes a reader got then depended on row order.
 *
 * Pins three things:
 *  - exactly one branchless latest head per item/file/applicability survives a
 *    promotion (the newest branch upload wins, the inherited copy becomes
 *    history);
 *  - the primary-model and user-thumbnail flags follow the item, not the row:
 *    the demoted head's flags are re-applied to the winner, so a release does
 *    not leave the item without its primary model;
 *  - with no branchless head to demote, promotion still yields one head and
 *    invents no flags.
 *
 * The repository does not carry the database backstop for this (a partial
 * unique index is deliberately left to a later change, once every file-writing
 * path follows the same rule), so this suite is the guard.
 *
 * Run: npx vitest run cascadia-api/src/vault/services/FileService.promoteFilesToMain.test.ts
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
} from 'vitest'
import { and, eq, isNull } from 'drizzle-orm'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { insertTestDocument } from '@/__tests__/fixtures/items'
import { programs, vaultFiles } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { FileService } from '@/vault/services/FileService'
import '@/items/registerItemTypes.server'

describe('FileService.promoteFilesToMain — one head, flags follow the item', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let itemId: string
  let branchId: string
  let unique: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Release Head Program',
          code: `RHP-${unique}`,
          createdBy: user.id,
        })
        .returning(),
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Release Head Design',
        code: `RHD-${unique}`,
        designType: 'Engineering',
      },
      user.id,
    )
    const branch = await BranchService.createWorkspaceBranch(
      design.id,
      user.id,
      `release-head-${unique}`,
    )
    branchId = branch.id
    const { item } = await insertTestDocument(testDb.db, null, user.id)
    itemId = item.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** One vault row for the item; filename is stable so rows group as one file. */
  function fileRow(overrides: Record<string, unknown> = {}) {
    const hash = randomUUID()
    return {
      itemId,
      fileName: 'bracket.dwg',
      originalFileName: 'bracket.dwg',
      fileSize: 2048,
      mimeType: 'application/acad',
      fileHash: hash,
      storageType: 'local',
      storagePath: `release-head/${hash}.dwg`,
      uploadedBy: user.id,
      ...overrides,
    }
  }

  /** The branchless latest heads of the item's one file. */
  async function latestMainHeads() {
    return await testDb.db
      .select({
        id: vaultFiles.id,
        originalFileName: vaultFiles.originalFileName,
        fileVersion: vaultFiles.fileVersion,
        isPrimaryModel: vaultFiles.isPrimaryModel,
        isItemThumbnail: vaultFiles.isItemThumbnail,
      })
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.branchId),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .orderBy(vaultFiles.fileVersion)
  }

  it('promotes the newest branch upload and carries the head flags onto it', async () => {
    const older = new Date(Date.now() - 3_600_000)
    // Must be newer than the branch row: that is how a genuine branch upload is
    // told apart from a checkout copy (copies keep their original upload time).
    const newer = new Date(Date.now() + 60_000)
    const head = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            fileVersion: 1,
            isLatestVersion: true,
            uploadedAt: older,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )
    const inherited = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileVersion: 1,
            isLatestVersion: true,
            // Checkout copies the main head's flags onto the branch; this is
            // where the release must pick them up from.
            isPrimaryModel: true,
            isItemThumbnail: true,
            uploadedAt: older,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )
    const branchUpload = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileVersion: 2,
            isLatestVersion: true,
            uploadedAt: newer,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )

    const promoted = await FileService.promoteFilesToMain(branchId)
    expect(promoted).toBe(2)

    const heads = await latestMainHeads()
    expect(heads).toHaveLength(1)
    const winner = heads.at(0)
    expect(winner?.id).toBe(branchUpload.id)
    expect(winner?.isPrimaryModel).toBe(true)
    expect(winner?.isItemThumbnail).toBe(true)

    const demotedHead = takeFirst(
      await testDb.db
        .select({
          isLatestVersion: vaultFiles.isLatestVersion,
          isPrimaryModel: vaultFiles.isPrimaryModel,
          isItemThumbnail: vaultFiles.isItemThumbnail,
        })
        .from(vaultFiles)
        .where(eq(vaultFiles.id, head.id)),
    )
    expect(demotedHead.isLatestVersion).toBe(false)
    expect(demotedHead.isPrimaryModel).toBe(false)
    expect(demotedHead.isItemThumbnail).toBe(false)

    // The inherited copy is history and must not claim a head either.
    const inheritedRow = takeFirst(
      await testDb.db
        .select({
          isLatestVersion: vaultFiles.isLatestVersion,
          branchId: vaultFiles.branchId,
        })
        .from(vaultFiles)
        .where(eq(vaultFiles.id, inherited.id)),
    )
    expect(inheritedRow.isLatestVersion).toBe(false)
    expect(inheritedRow.branchId).toBeNull()
  })

  it('promotes one head without inventing flags when there is no branchless head', async () => {
    const older = new Date(Date.now() - 3_600_000)
    const branchUpload = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileVersion: 1,
            isLatestVersion: true,
            uploadedAt: new Date(Date.now() + 60_000),
          }),
        )
        .returning({ id: vaultFiles.id }),
    )
    await testDb.db.insert(vaultFiles).values(
      fileRow({
        branchId,
        fileVersion: 1,
        isLatestVersion: true,
        uploadedAt: older,
      }),
    )

    await FileService.promoteFilesToMain(branchId)

    const heads = await latestMainHeads()
    expect(heads).toHaveLength(1)
    expect(heads.at(0)?.id).toBe(branchUpload.id)
    expect(heads.at(0)?.isPrimaryModel).toBe(false)
    expect(heads.at(0)?.isItemThumbnail).toBe(false)
  })
  it('leaves untouched same-named current files alone instead of moving one into history', async () => {
    const oldUpload = new Date(Date.now() - 7_200_000)
    const recentUpload = new Date(Date.now() - 3_600_000)
    const brandNew = new Date(Date.now() + 60_000)

    // Two separate current files that happen to share a name: uploading a
    // second file with the same name is a supported path and must survive a
    // release of something else.
    const untouchedOlder = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            fileName: 'scan.pdf',
            originalFileName: 'scan.pdf',
            fileVersion: 1,
            isLatestVersion: true,
            uploadedAt: oldUpload,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )
    const untouchedNewer = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            fileName: 'scan.pdf',
            originalFileName: 'scan.pdf',
            fileVersion: 2,
            isLatestVersion: true,
            uploadedAt: recentUpload,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )

    // Checkout copies both onto the branch, keeping their upload times.
    const copyOlder = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileName: 'scan.pdf',
            originalFileName: 'scan.pdf',
            fileVersion: 1,
            isLatestVersion: true,
            uploadedAt: oldUpload,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )
    const copyNewer = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileName: 'scan.pdf',
            originalFileName: 'scan.pdf',
            fileVersion: 2,
            isLatestVersion: true,
            uploadedAt: recentUpload,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )

    // The release does change another file, so this is a normal merge.
    await testDb.db.insert(vaultFiles).values(
      fileRow({
        fileName: 'bracket.step',
        originalFileName: 'bracket.step',
        fileVersion: 1,
        isLatestVersion: true,
        uploadedAt: oldUpload,
      }),
    )
    const bracketCopy = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileName: 'bracket.step',
            originalFileName: 'bracket.step',
            fileVersion: 1,
            isLatestVersion: true,
            uploadedAt: oldUpload,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )
    const bracketUpload = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(
          fileRow({
            branchId,
            fileName: 'bracket.step',
            originalFileName: 'bracket.step',
            fileVersion: 2,
            isLatestVersion: true,
            uploadedAt: brandNew,
          }),
        )
        .returning({ id: vaultFiles.id }),
    )

    await FileService.promoteFilesToMain(branchId)

    const heads = await latestMainHeads()
    const scanHeads = heads.filter(
      (head) => head.originalFileName === 'scan.pdf',
    )
    expect(scanHeads.map((head) => head.id).sort()).toEqual(
      [untouchedOlder.id, untouchedNewer.id].sort(),
    )
    const bracketHeads = heads.filter(
      (head) => head.originalFileName === 'bracket.step',
    )
    expect(bracketHeads).toHaveLength(1)
    expect(bracketHeads.at(0)?.id).toBe(bracketUpload.id)

    // The copies are history, not current files of the item.
    for (const copy of [copyOlder, copyNewer, bracketCopy]) {
      const row = takeFirst(
        await testDb.db
          .select({
            isLatestVersion: vaultFiles.isLatestVersion,
            branchId: vaultFiles.branchId,
          })
          .from(vaultFiles)
          .where(eq(vaultFiles.id, copy.id)),
      )
      expect(row.isLatestVersion).toBe(false)
      expect(row.branchId).toBeNull()
    }
  })
})
