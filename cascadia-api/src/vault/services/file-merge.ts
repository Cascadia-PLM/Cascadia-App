// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The three-way merge of one item's files: what a branch has to take in when
 * main released the item meanwhile.
 *
 * Files hang off an item *version*, so a branch's working copy and main's new
 * release each hold their own rows, and nothing on a row says which row of the
 * other version it corresponds to. Two facts stand in for that:
 *
 * - **A copy shares its `storagePath` with its original, and every upload,
 *   check-in and rewrite writes a fresh one.** The path is the identity of a
 *   piece of content across item versions.
 * - **A working copy keeps a row for everything it ever held.** A check-in
 *   demotes the old row and a delete marks it. So a path main has and the
 *   working copy has no row for at all is news from main, while one it has a
 *   dead row for is something the branch itself replaced or deleted.
 *
 * The second is why "did the branch have it" is answered from the branch's own
 * rows and never from the base's. The base row keeps changing after the branch
 * copied it: a file uploaded there before its change order's first save
 * becomes an ordinary file of the old revision once that order releases.
 *
 * Files are compared by name and applicability, as a release compares them
 * when an upload replaces a file. Generated previews are left out: every one
 * is called `thumbnail.png`, and each travels with the file it depicts.
 */

import { THUMBNAIL_FILE_CATEGORY } from '@cascadia/commons/vault/file-categories'
import type { FieldConflict } from '@cascadia/commons/services/types/conflicts'
import type { vaultFiles } from '../../db/schema'
import type { ChangesInPlace } from '../../services/version-taken'

export type VaultFileRow = typeof vaultFiles.$inferSelect

export type FileMergeSide = 'ours' | 'theirs'

/** One file name on which main and the branch no longer agree. */
export interface FileChange {
  key: string
  /** Both sides changed it, so somebody has to choose. */
  conflict: boolean
  /** How it reads in a conflict list, and the name a resolution goes by. */
  display: FieldConflict
  /**
   * A converted model has no say of its own: it goes with the file it was
   * converted from, named here by key.
   */
  follows: string | null
  /** The branch's current files of this name. */
  ours: Array<VaultFileRow>
  /** Main's current files of this name. */
  theirs: Array<VaultFileRow>
  /** Those of main's that the branch has never had. */
  incoming: Array<VaultFileRow>
  /** Those of the branch's that came from main, and that main has let go. */
  outdated: Array<VaultFileRow>
  /** Those of the branch's that were uploaded on it. */
  own: Array<VaultFileRow>
}

/** What to do to the branch's rows, worked out from a plan and its choices. */
export interface FileMergeActions {
  /** Main's files to copy in as current. */
  take: Array<VaultFileRow>
  /**
   * Main's files to copy in as history, because the branch's was kept. Without
   * a row for it the same choice would come up again at the next release, and
   * main's version would be nowhere in the new revision.
   */
  keepAsHistory: Array<VaultFileRow>
  /** The branch's files that a newer one replaces. */
  demote: Array<VaultFileRow>
  /** The branch's files that main deleted. */
  remove: Array<VaultFileRow>
}

const isCurrent = (file: VaultFileRow) =>
  file.isLatestVersion && file.deletedAt === null

/** Which file this is, as far as a release is concerned. */
export function fileKey(
  fileName: string,
  applicability: VaultFileRow['applicability'],
): string {
  return `${fileName.toLowerCase()}\u0000${JSON.stringify(applicability)}`
}

const keyOf = (file: VaultFileRow) =>
  fileKey(file.originalFileName, file.applicability)

const pathsOf = (files: Array<VaultFileRow>) =>
  new Set(files.map((file) => file.storagePath))

/**
 * The stored name of the file a converted model was made from, as a key. Both
 * converters name their output after it, `bracket.step.glb`, and no upload is
 * stored under such a name: `sanitizeFilename` takes the inner dot out.
 */
function convertedFrom(file: VaultFileRow): string | null {
  const source = /^(.+\.[^.]+)\.(?:glb|stl)$/i.exec(file.fileName)?.[1]
  return source ? fileKey(source, file.applicability) : null
}

/** Two files of one name can apply to different options; say which. */
function applicabilityLabel({ applicability }: VaultFileRow): string {
  if (!applicability) return ''
  const conditions = applicability.any.map((condition) =>
    condition.all
      .map(({ family, values }) => `${family}: ${values.join('/')}`)
      .join(', '),
  )
  return ` (${conditions.join(' or ')})`
}

/** One side's state in words: the content is named, so two never read alike. */
function describe(files: Array<VaultFileRow>): string {
  return files
    .map(
      (file) =>
        `v${file.fileVersion}, ${file.uploadedAt.toISOString().slice(0, 10)} (${file.fileHash.slice(0, 8)})`,
    )
    .join('; ')
}

/**
 * The current files of `ours` that `theirs` does not have, by name,
 * applicability and content, as they read in a conflict list. For two items
 * that descend from no common version. Previews and converted models are left
 * out: each stands for a file that is compared itself.
 */
export function filesOnlyOn(
  ours: Array<VaultFileRow>,
  theirs: Array<VaultFileRow>,
): Array<FieldConflict> {
  const compared = (files: Array<VaultFileRow>) =>
    files.filter(
      (file) =>
        isCurrent(file) &&
        file.fileCategory !== THUMBNAIL_FILE_CATEGORY &&
        convertedFrom(file) === null,
    )
  return compared(ours).flatMap((file) => {
    const named = compared(theirs).filter(
      (other) => keyOf(other) === keyOf(file),
    )
    return named.some((other) => other.fileHash === file.fileHash)
      ? []
      : [
          {
            fieldName:
              `File ${file.originalFileName}` + applicabilityLabel(file),
            baseValue: null,
            ourValue: describe([file]),
            theirValue: named.length > 0 ? describe(named) : null,
          },
        ]
  })
}

/**
 * The files of main's row as they were when a branch copied it, main having
 * changed that very row since: what the copy has a row for, because it was
 * given one for each file main had. A file main has now is one of them as it
 * is. One that it replaced or deleted counts as there only if that happened
 * afterwards, for a rebase that keeps the branch's version against a deletion
 * has settled it.
 */
export function filesAsTaken(
  theirs: Array<VaultFileRow>,
  ours: Array<VaultFileRow>,
  since: ChangesInPlace | null,
): Array<VaultFileRow> {
  const copied = pathsOf(ours)
  const removed = new Set(
    (since?.recorded ?? [])
      .filter((change) => change.fieldName === 'file_removed')
      .map((change) => (change.oldValue as { fileId?: string }).fileId),
  )
  const changedSince = new Set(
    theirs
      .filter((file) =>
        isCurrent(file) ? !copied.has(file.storagePath) : removed.has(file.id),
      )
      .map(keyOf),
  )
  return theirs
    .filter(
      (file) =>
        copied.has(file.storagePath) &&
        (isCurrent(file) ||
          removed.has(file.id) ||
          (file.deletedAt === null && changedSince.has(keyOf(file)))),
    )
    .map((file) => ({ ...file, isLatestVersion: true, deletedAt: null }))
}

/**
 * Compare the rows of three versions of one item, each already narrowed to
 * what its reader may see, dead rows included.
 */
export function planFileMerge(versions: {
  /** The version the branch was based on, as main sees it. */
  base: Array<VaultFileRow>
  /** The branch's working copy. */
  ours: Array<VaultFileRow>
  /** Main's current version. */
  theirs: Array<VaultFileRow>
  /**
   * The branch has no copy yet, and `ours` is main's old row with the branch's
   * uploads on it. Its dead rows are then main's history and say nothing about
   * the branch, and what it holds can be later than what main released from
   * it: a superseded PDF is stamped in place.
   */
  shared: boolean
}): Array<FileChange> {
  const [base, ours, theirs] = [
    versions.base,
    versions.ours,
    versions.theirs,
  ].map((files) =>
    files.filter((file) => file.fileCategory !== THUMBNAIL_FILE_CATEGORY),
  ) as [Array<VaultFileRow>, Array<VaultFileRow>, Array<VaultFileRow>]
  const basePaths = pathsOf(base)
  const held = versions.shared ? ours.filter(isCurrent) : ours
  const heldPaths = pathsOf(held)
  const theirPaths = pathsOf(theirs)
  const theirCurrentPaths = pathsOf(theirs.filter(isCurrent))

  const keyByStoredName = new Map<string, string>()
  const compared = new Map<string, FileChange & { changed: boolean }>()
  for (const file of [...theirs, ...ours].filter(isCurrent)) {
    const key = keyOf(file)
    keyByStoredName.set(fileKey(file.fileName, file.applicability), key)
    if (compared.has(key)) continue
    const currentOf = (files: Array<VaultFileRow>) =>
      files.filter((other) => isCurrent(other) && keyOf(other) === key)
    const before = currentOf(base)
    const our = currentOf(ours)
    const their = currentOf(theirs)
    // The same bytes uploaded on both sides are not a difference.
    const sameContent = (one: VaultFileRow, others: Array<VaultFileRow>) =>
      others.some((other) => other.fileHash === one.fileHash)

    const heldHere = held.filter((one) => keyOf(one) === key)
    const incoming = their.filter(
      (one) => !heldPaths.has(one.storagePath) && !sameContent(one, heldHere),
    )
    const outdated = our.filter(
      (one) =>
        basePaths.has(one.storagePath) &&
        !theirCurrentPaths.has(one.storagePath) &&
        !sameContent(one, their),
    )
    const own = our.filter(
      (one) =>
        !basePaths.has(one.storagePath) &&
        !theirPaths.has(one.storagePath) &&
        !sameContent(one, their),
    )
    // Main had it, and the branch holds a row that descends from main's.
    const sharedBefore =
      before.length > 0 &&
      ours.some((one) => keyOf(one) === key && basePaths.has(one.storagePath))
    const changedOnBoth =
      own.length > 0 &&
      incoming.some(
        (one) => !versions.shared || !basePaths.has(one.storagePath),
      )
    const deletedOnBranch =
      incoming.length > 0 && our.length === 0 && sharedBefore
    const deletedOnMain = own.length > 0 && their.length === 0 && sharedBefore

    const had = (files: Array<VaultFileRow>) =>
      files.length > 0 ? describe(files) : before.length > 0 ? 'deleted' : null
    compared.set(key, {
      key,
      conflict: changedOnBoth || deletedOnBranch || deletedOnMain,
      display: {
        fieldName: `File ${file.originalFileName}` + applicabilityLabel(file),
        baseValue: before.length > 0 ? describe(before) : null,
        ourValue: had(own.length > 0 ? own : our),
        theirValue: had(their),
      },
      follows: convertedFrom(file),
      ours: our,
      theirs: their,
      incoming,
      outdated,
      own,
      changed: incoming.length > 0 || outdated.length > 0 || deletedOnMain,
    })
  }

  const changes: Array<FileChange> = []
  for (const { changed, ...change } of compared.values()) {
    const follows = keyByStoredName.get(change.follows ?? '') ?? null
    const source = follows ? compared.get(follows) : undefined
    if (!source) {
      if (changed) changes.push({ ...change, follows: null })
      continue
    }
    // Both sides re-converted one unchanged source: nothing to choose between.
    if (!source.changed) {
      if (changed) changes.push({ ...change, follows, conflict: false })
      continue
    }
    const differ =
      change.ours.length !== change.theirs.length ||
      change.ours.some((one) => !pathsOf(change.theirs).has(one.storagePath))
    if (differ) changes.push({ ...change, follows, conflict: false })
  }
  return changes.sort((one, other) => (one.key < other.key ? -1 : 1))
}

/**
 * Which side a resolution picked. It carries the chosen *value*, as it does
 * for an item's fields; anything else is not an answer. Relationship lines are
 * answered the same way (`services/line-merge.ts`).
 */
export function chosenSide(
  change: Pick<FileChange, 'display'>,
  resolutions: Record<string, unknown> | undefined,
): FileMergeSide | null {
  const { fieldName, ourValue, theirValue } = change.display
  if (!resolutions || !(fieldName in resolutions)) return null
  const value = resolutions[fieldName]
  return value === ourValue ? 'ours' : value === theirValue ? 'theirs' : null
}

/** Turn a plan into row changes. Every conflict must have a side. */
export function fileMergeActions(
  changes: Array<FileChange>,
  sideOf: (change: FileChange) => FileMergeSide | null,
): FileMergeActions {
  const actions: FileMergeActions = {
    take: [],
    keepAsHistory: [],
    demote: [],
    remove: [],
  }
  const byKey = new Map(changes.map((change) => [change.key, change]))

  for (const change of changes) {
    let side: FileMergeSide | null = null
    if (change.conflict) {
      side = sideOf(change)
      if (!side) {
        throw new Error(`No side chosen for ${change.display.fieldName}`)
      }
    } else if (change.follows) {
      const source = byKey.get(change.follows)
      if (source) side = source.conflict ? sideOf(source) : 'theirs'
      // The source did not change on main, so the branch's model is right if
      // it made one.
      else if (change.own.length > 0) side = 'ours'
    }

    if (side === 'ours') {
      actions.keepAsHistory.push(...change.incoming)
      continue
    }
    const ourPaths = pathsOf(change.ours)
    const theirPaths = pathsOf(change.theirs)
    // Choosing main's side means its files and no others. Where nobody had to
    // choose, only what came from main is main's to change.
    const take =
      side === 'theirs'
        ? change.theirs.filter((file) => !ourPaths.has(file.storagePath))
        : change.incoming
    const drop =
      side === 'theirs'
        ? change.ours.filter((file) => !theirPaths.has(file.storagePath))
        : change.outdated
    actions.take.push(...take)
    ;(change.theirs.length > 0 ? actions.demote : actions.remove).push(...drop)
  }
  return actions
}
