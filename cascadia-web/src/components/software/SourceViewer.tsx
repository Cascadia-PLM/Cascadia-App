// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown,
  ChevronRight,
  File,
  FileArchive,
  FileDiff,
  FilePlus,
  Folder,
  FolderOpen,
  GitCommitHorizontal,
  Lock,
  Pencil,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { languageFor } from './language'
import { SourceDiffDialog } from './SourceDiffDialog'
import { sourceViewer_i18n_namespace } from './SourceViewer.i18n'
import type { Extension } from '@codemirror/state'
import type { SourceDiffTarget } from './SourceDiffDialog'
import type { SoftwareManifestEntry, SoftwareVersion } from '@/query'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Textarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiErrorFromResponse, apiFetch } from '@/api/client'
import {
  softwareDiffQuery,
  softwareFileQuery,
  softwareTreeQuery,
  softwareVersionsQuery,
  useInvalidateResources,
  useResourceMutation,
} from '@/query'
import { cn } from '@/utils'
import { common_i18n_namespace } from '@/i18n/common.i18n'

// ============================================================================
// Types
// ============================================================================

interface SourceViewerProps {
  itemId: string
  /** Show the import affordance (server still enforces branch protection) */
  canImport?: boolean
  /** Enable in-app editing (server still enforces checkout/lock rules) */
  canEdit?: boolean
  /**
   * Why writing is unavailable, when the caller knows. Rendered where the
   * edit controls would be: without it a read-only tree looks identical to
   * one nobody has touched, and the reason (protected main, a locked ECO
   * branch, someone else's checkout) is exactly what tells the user what to
   * do next.
   */
  readOnlyReason?: string
  /** Called after a successful import/commit so the parent can refresh */
  onImported?: () => void
  /** Called with whether there is typed text that has not been saved yet */
  onUnsavedChange?: (hasUnsaved: boolean) => void
}

// ============================================================================
// File-tree building (flat manifest paths -> nested folders)
// ============================================================================

interface TreeNode {
  name: string
  path: string
  children: Map<string, TreeNode>
  entry?: SoftwareManifestEntry
}

function buildTree(entries: Array<SoftwareManifestEntry>): TreeNode {
  const root: TreeNode = { name: '', path: '', children: new Map() }
  for (const entry of entries) {
    const segments = entry.path.split('/')
    let node = root
    for (let i = 0; i < segments.length; i++) {
      const name = segments[i]!
      const path = segments.slice(0, i + 1).join('/')
      let child = node.children.get(name)
      if (!child) {
        child = { name, path, children: new Map() }
        node.children.set(name, child)
      }
      node = child
    }
    node.entry = entry
  }
  return root
}

/** Folders first, then files, each alphabetically. */
function sortedChildren(node: TreeNode): Array<TreeNode> {
  return Array.from(node.children.values()).sort((a, b) => {
    const aIsDir = a.children.size > 0
    const bIsDir = b.children.size > 0
    if (aIsDir !== bIsDir) return aIsDir ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const DIFF_STATUS_VARIANT = {
  added: 'success',
  removed: 'destructive',
  modified: 'default',
} as const

// ============================================================================
// CodeMirror editor (read-only or editable)
// ============================================================================

function CodeEditor({
  content,
  path,
  readOnly,
  onChange,
}: {
  content: string
  path: string
  readOnly: boolean
  onChange?: (doc: string) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    if (!containerRef.current) return

    const isDark = document.documentElement.classList.contains('dark')
    const extensions: Array<Extension> = [
      basicSetup,
      EditorView.theme({
        '&': { fontSize: '13px' },
        '.cm-scroller': { fontFamily: 'ui-monospace, monospace' },
      }),
    ]
    if (readOnly) {
      extensions.push(
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
      )
    } else {
      extensions.push(
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current?.(update.state.doc.toString())
          }
        }),
      )
    }
    const lang = languageFor(path)
    if (lang) extensions.push(lang)
    if (isDark) extensions.push(oneDark)

    const view = new EditorView({
      state: EditorState.create({ doc: content, extensions }),
      parent: containerRef.current,
    })

    return () => view.destroy()
    // Recreate only when switching files or toggling edit mode - `content`
    // is the initial doc, not a controlled value. A background refetch of
    // the same file therefore leaves the user's in-progress edits alone.
  }, [path, readOnly])

  return <div ref={containerRef} className="max-h-[65vh] overflow-auto" />
}

// ============================================================================
// Tree rendering
// ============================================================================

function TreeNodeRow({
  node,
  depth,
  selectedPath,
  dirtyPaths,
  onSelect,
}: {
  node: TreeNode
  depth: number
  selectedPath: string | null
  dirtyPaths: Set<string>
  onSelect: (path: string) => void
}) {
  const { t: tc } = useTranslation(common_i18n_namespace)
  const isDir = node.children.size > 0
  const [open, setOpen] = useState(depth < 2)

  if (isDir) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-sm text-fg-secondary hover:bg-surface-muted"
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )}
          {open ? (
            <FolderOpen className="h-4 w-4 shrink-0 text-warning-fg" />
          ) : (
            <Folder className="h-4 w-4 shrink-0 text-warning-fg" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
        {open &&
          sortedChildren(node).map((child) => (
            <TreeNodeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              dirtyPaths={dirtyPaths}
              onSelect={onSelect}
            />
          ))}
      </div>
    )
  }

  const isDirty = dirtyPaths.has(node.path)

  return (
    <button
      type="button"
      onClick={() => node.entry && onSelect(node.entry.path)}
      className={cn(
        'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-sm hover:bg-surface-muted',
        selectedPath === node.path
          ? 'bg-accent-soft text-accent-fg'
          : 'text-fg-secondary',
      )}
      style={{ paddingLeft: `${depth * 14 + 8 + 18}px` }}
    >
      <File className="h-4 w-4 shrink-0 text-fg-subtle" />
      <span className="truncate">{node.name}</span>
      {isDirty && (
        <span
          className="ml-auto h-2 w-2 shrink-0 rounded-full bg-warning"
          title={tc('unsavedChanges')}
        />
      )}
    </button>
  )
}

// ============================================================================
// Revision compare: the "which version" side of the dialog
// ============================================================================

function VersionPicker({
  versions,
  isLoading,
  isError,
  onPick,
}: {
  versions: Array<SoftwareVersion>
  isLoading: boolean
  isError: boolean
  onPick: (version: SoftwareVersion) => void
}) {
  const { t } = useTranslation(sourceViewer_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  if (isLoading) {
    return (
      <p className="py-6 text-center text-sm text-fg-muted">
        {t('loadingVersions')}
      </p>
    )
  }

  if (isError) {
    return (
      <p className="py-6 text-center text-sm text-danger-fg">
        {t('versionsLoadFailed')}
      </p>
    )
  }

  if (versions.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-fg-muted">
        {t('noOtherVersions')}
      </p>
    )
  }

  return (
    <div className="space-y-1">
      {versions.map((v) => (
        <button
          key={v.id}
          type="button"
          onClick={() => onPick(v)}
          className="flex w-full items-center justify-between rounded border border-border px-3 py-2 text-left text-sm hover:bg-surface-muted"
        >
          <span className="font-mono">
            {tc('revisionWithValue', { revision: v.revision })}
          </span>
          <span className="text-fg-muted">
            {v.state}
            {v.isCurrent ? t('currentSuffix') : ''}
          </span>
        </button>
      ))}
    </div>
  )
}

// ============================================================================
// SourceViewer
// ============================================================================

export function SourceViewer({
  itemId,
  canImport = true,
  canEdit = false,
  readOnlyReason,
  onImported,
  onUnsavedChange,
}: SourceViewerProps) {
  const { handleError, showSuccess } = useErrorHandler()
  const { confirm } = useAlertDialog()
  const invalidate = useInvalidateResources()
  const { t } = useTranslation(sourceViewer_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  // Which file the user is looking at. Selection is local; the file read
  // below follows it through the cache, so re-opening a file it already
  // holds costs nothing.
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [isImporting, setIsImporting] = useState(false)

  // Editing state: path -> edited content (differs from saved draft)
  const [dirtyFiles, setDirtyFiles] = useState<Map<string, string>>(new Map())
  const [isSavingDraft, setIsSavingDraft] = useState(false)
  const [commitDialogOpen, setCommitDialogOpen] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')
  const [newFileDialogOpen, setNewFileDialogOpen] = useState(false)
  const [newFilePath, setNewFilePath] = useState('')
  const [renameDialogOpen, setRenameDialogOpen] = useState(false)
  const [renameTo, setRenameTo] = useState('')

  // Revision compare: which dialog is open and which version is the other
  // side. Both of the reads it needs hang off those two pieces of state.
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareFrom, setCompareFrom] = useState<SoftwareVersion | null>(null)
  const [diffTarget, setDiffTarget] = useState<SourceDiffTarget | null>(null)

  const zipInputRef = useRef<HTMLInputElement>(null)
  const filesInputRef = useRef<HTMLInputElement>(null)

  const {
    data: tree,
    isPending: isLoadingTree,
    isError: treeFailed,
    refetch: refetchTree,
  } = useQuery(softwareTreeQuery(itemId, { draft: true }))

  const {
    data: fileContent,
    isLoading: isLoadingFile,
    isError: fileFailed,
  } = useQuery(softwareFileQuery(itemId, selectedPath, { draft: true }))

  const {
    data: versionList,
    isLoading: isLoadingVersions,
    isError: versionsFailed,
  } = useQuery(softwareVersionsQuery(itemId, compareOpen))

  const { data: compareChanges, isError: diffFailed } = useQuery(
    softwareDiffQuery(itemId, compareFrom?.id ?? null),
  )

  const hasDraft = !!tree?.draftManifestId
  const dirtyCount = dirtyFiles.size
  const hasUnsaved = dirtyCount > 0
  useEffect(() => {
    onUnsavedChange?.(hasUnsaved)
    return () => onUnsavedChange?.(false)
  }, [hasUnsaved, onUnsavedChange])

  const rootNode = useMemo(
    () => (tree ? buildTree(tree.entries) : null),
    [tree],
  )

  // This item is always in the list the endpoint returns; it is the side
  // being compared against, not a candidate.
  const versions = useMemo(
    () => (versionList ?? []).filter((v) => v.id !== itemId),
    [versionList, itemId],
  )

  // --------------------------------------------------------------------------
  // Draft editing
  // --------------------------------------------------------------------------

  const markDirty = useCallback((path: string, content: string) => {
    setDirtyFiles((prev) => new Map(prev).set(path, content))
  }, [])

  /**
   * Flush every edited file into the draft tree.
   *
   * Stays imperative rather than moving to `useResourceMutation`: it is a
   * loop over one PUT per dirty file, and the callers (the Save button, the
   * auto-save interval, the commit flow) each need its boolean verdict
   * before deciding what to do next. Invalidation happens once, after the
   * whole batch, so a save does not restage the tree per file.
   */
  const saveDraft = useCallback(async (): Promise<boolean> => {
    if (dirtyFiles.size === 0) return true
    setIsSavingDraft(true)
    try {
      for (const [path, content] of dirtyFiles) {
        await apiFetch(`/api/v1/software/${itemId}/file`, {
          method: 'PUT',
          body: JSON.stringify({ path, content }),
        })
      }
      setDirtyFiles(new Map())
      await invalidate('software')
      return true
    } catch (error) {
      handleError(error, { title: t('failedToSaveDraft') })
      return false
    } finally {
      setIsSavingDraft(false)
    }
  }, [dirtyFiles, itemId, handleError, invalidate, t])

  // Auto-save dirty files every 30s (proposal §5.2). Nothing is dirty means
  // no interval at all, so an idle viewer never invalidates anything.
  useEffect(() => {
    if (!canEdit || dirtyFiles.size === 0) return
    const timer = setInterval(() => {
      void saveDraft()
    }, 30_000)
    return () => clearInterval(timer)
  }, [canEdit, dirtyFiles.size, saveDraft])

  const { mutate: commitSource, isPending: isCommitPending } =
    useResourceMutation<void, Error, string>({
      mutationFn: async (message) => {
        await apiFetch(`/api/v1/software/${itemId}/commit`, {
          method: 'POST',
          body: JSON.stringify({ message }),
        })
      },
      invalidates: ['software'],
      onSuccess: (_result, message) => {
        showSuccess(t('changesCommitted'), message)
        setCommitDialogOpen(false)
        setCommitMessage('')
        onImported?.()
      },
      onError: (error) => handleError(error, { title: t('failedToCommit') }),
    })

  const isCommitting = isSavingDraft || isCommitPending

  const handleCommit = useCallback(async () => {
    const message = commitMessage.trim()
    if (!message) return
    // Uncommitted edits belong in the commit, so they have to reach the draft
    // tree first; a failed save has already reported itself.
    const saved = await saveDraft()
    if (!saved) return
    commitSource(message)
  }, [commitMessage, saveDraft, commitSource])

  const { mutate: discardDraft } = useResourceMutation({
    mutationFn: async () => {
      await apiFetch(`/api/v1/software/${itemId}/draft/discard`, {
        method: 'POST',
      })
    },
    invalidates: ['software'],
    onSuccess: () => setDirtyFiles(new Map()),
    onError: (error) =>
      handleError(error, { title: t('failedToDiscardDraft') }),
  })

  const handleDiscard = useCallback(() => {
    confirm({
      title: t('discardDraft'),
      description: t('discardDraftDescription'),
      actionLabel: tc('discard'),
      cancelLabel: t('keepEditing'),
      variant: 'destructive',
      onConfirm: () => {
        // Drop the selection before the write: a file that exists only in the
        // draft stops existing the moment the discard lands, and the
        // invalidation that follows would otherwise chase it.
        setSelectedPath(null)
        discardDraft()
      },
    })
  }, [confirm, discardDraft, t])

  const { mutate: createFile } = useResourceMutation<string, Error, string>({
    mutationFn: async (path) => {
      const result = await apiFetch<{ data: { path: string } }>(
        `/api/v1/software/${itemId}/file`,
        {
          method: 'PUT',
          body: JSON.stringify({ path, content: '' }),
        },
      )
      return result.data.path
    },
    invalidates: ['software'],
    onSuccess: (storedPath) => {
      setNewFileDialogOpen(false)
      setNewFilePath('')
      // Invalidation has already settled, so the tree holds the new file by
      // the time the selection points at it. Select the path the server
      // stored, not the one typed: it normalizes before writing the entry,
      // and a read of anything else 404s.
      setSelectedPath(storedPath)
    },
    onError: (error) => handleError(error, { title: t('failedToCreateFile') }),
  })

  const handleCreateFile = useCallback(() => {
    const path = newFilePath.trim()
    if (!path) return
    createFile(path)
  }, [newFilePath, createFile])

  const { mutate: renameFile } = useResourceMutation<
    string,
    Error,
    { fromPath: string; toPath: string }
  >({
    mutationFn: async ({ fromPath, toPath }) => {
      const result = await apiFetch<{ data: { path: string } }>(
        `/api/v1/software/${itemId}/file/rename`,
        {
          method: 'POST',
          body: JSON.stringify({ fromPath, toPath }),
        },
      )
      return result.data.path
    },
    invalidates: ['software'],
    onSuccess: (storedPath) => {
      setRenameDialogOpen(false)
      // Follow the file to its new name rather than dropping the user back to
      // an empty pane. The old path was deselected before the write, so no
      // read ever went after the name the server has just retired. The name
      // to follow is the one the server reports storing — a typed 'src\b.c'
      // becomes 'src/b.c' there, and only that spelling reads back.
      setSelectedPath(storedPath)
    },
    onError: (error) => handleError(error, { title: t('failedToRenameFile') }),
  })

  const handleRename = useCallback(() => {
    const toPath = renameTo.trim()
    if (selectedPath === null || !toPath) return
    setSelectedPath(null)
    renameFile({ fromPath: selectedPath, toPath })
  }, [selectedPath, renameTo, renameFile])

  const { mutate: deleteFile } = useResourceMutation<void, Error, string>({
    mutationFn: async (path) => {
      await apiFetch(
        `/api/v1/software/${itemId}/file?path=${encodeURIComponent(path)}`,
        { method: 'DELETE' },
      )
    },
    invalidates: ['software'],
    onError: (error) => handleError(error, { title: tc('failedToDeleteFile') }),
  })

  const handleDeleteFile = useCallback(() => {
    if (selectedPath === null) return
    const path = selectedPath
    confirm({
      title: tc('deleteFile'),
      description: t('deleteFileDescription', { path }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: () => {
        setDirtyFiles((prev) => {
          const next = new Map(prev)
          next.delete(path)
          return next
        })
        setSelectedPath(null)
        deleteFile(path)
      },
    })
  }, [selectedPath, confirm, deleteFile, t, tc])

  // --------------------------------------------------------------------------
  // Import (zip / files)
  // --------------------------------------------------------------------------

  const uploadFormData = useCallback(
    async (formData: FormData, successMessage: string) => {
      setIsImporting(true)
      try {
        // Raw fetch: apiFetch forces a JSON content-type, which breaks the
        // multipart boundary the browser must set for FormData.
        const response = await fetch(`/api/v1/software/${itemId}/files`, {
          method: 'POST',
          body: formData,
        })
        if (!response.ok) {
          throw await apiErrorFromResponse(response, t('importFailed'))
        }
        showSuccess(t('sourceImported'), successMessage)
        setSelectedPath(null)
        await invalidate('software')
        onImported?.()
      } catch (error) {
        handleError(error, { title: t('failedToImportSource') })
      } finally {
        setIsImporting(false)
      }
    },
    [itemId, showSuccess, handleError, invalidate, onImported, t],
  )

  const handleZipSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      const formData = new FormData()
      formData.append('files', file, file.name)
      // A zip import replaces the whole tree - it IS the tree
      formData.append('replace', 'true')
      await uploadFormData(formData, t('importedFile', { name: file.name }))
    },
    [uploadFormData, t],
  )

  const handleFilesSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (!files || files.length === 0) return
      const formData = new FormData()
      for (const file of Array.from(files)) {
        const rel =
          (file as { webkitRelativePath?: string }).webkitRelativePath ||
          file.name
        formData.append('files', file, rel)
      }
      e.target.value = ''
      await uploadFormData(
        formData,
        t('importedFiles', { count: files.length }),
      )
    },
    [uploadFormData, t],
  )

  // --------------------------------------------------------------------------
  // Render
  // --------------------------------------------------------------------------

  let saveDraftLabel: string = t('draftSaved')
  if (isSavingDraft) saveDraftLabel = tc('saving')
  else if (dirtyCount > 0) {
    saveDraftLabel = t('saveDraftCount', { count: dirtyCount })
  }
  const selectedFileHint = canEdit ? t('selectFileEdit') : t('selectFileView')

  const importButtons = canImport && !hasDraft && (
    <>
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={handleZipSelected}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFilesSelected}
      />
      <Button
        variant="outline"
        size="sm"
        disabled={isImporting}
        onClick={() => zipInputRef.current?.click()}
      >
        <FileArchive className="mr-2 h-4 w-4" />
        {isImporting ? tc('importing') : tc('importZip')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={isImporting}
        onClick={() => filesInputRef.current?.click()}
      >
        <Upload className="mr-2 h-4 w-4" />
        {tc('addFiles')}
      </Button>
    </>
  )

  const readOnlyNotice = !canEdit && readOnlyReason && (
    <p className="flex items-center gap-1.5 text-sm text-fg-muted">
      <Lock className="h-3.5 w-3.5 shrink-0" />
      {readOnlyReason}
    </p>
  )

  const editButtons = canEdit && (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setNewFileDialogOpen(true)}
      >
        <FilePlus className="mr-2 h-4 w-4" />
        {tc('newFile')}
      </Button>
      {(dirtyCount > 0 || hasDraft) && (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={isSavingDraft || dirtyCount === 0}
            onClick={() => void saveDraft()}
          >
            {saveDraftLabel}
          </Button>
          <Button size="sm" onClick={() => setCommitDialogOpen(true)}>
            <GitCommitHorizontal className="mr-2 h-4 w-4" />
            {tc('commit')}
          </Button>
          {hasDraft && (
            <Button variant="outline" size="sm" onClick={handleDiscard}>
              <Undo2 className="mr-2 h-4 w-4" />
              {tc('discard')}
            </Button>
          )}
        </>
      )}
    </>
  )

  if (isLoadingTree) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-fg-muted">
          {t('loadingSourceTree')}
        </CardContent>
      </Card>
    )
  }

  // A failed read used to fall through to the empty state below, which says
  // the item has no source at all — the opposite of "we could not tell".
  if (treeFailed && !tree) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-12">
          <p className="text-sm text-danger-fg">{t('sourceTreeLoadFailed')}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetchTree()}
          >
            {tc('retry')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  // Past both guards the tree is loaded: a failed *first* read returned
  // above, and a failed refetch still has the previous tree to show.
  if (tree.entries.length === 0 && !hasDraft) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-12">
          <p className="text-sm text-fg-muted">
            {canImport ? t('noSourceTreeImport') : t('noSourceTree')}
          </p>
          <div className="flex gap-2">
            {importButtons}
            {editButtons}
          </div>
          {readOnlyNotice}
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <p className="text-sm text-fg-muted">
            {tc('fileCount', { count: tree.fileCount })} ·{' '}
            {formatSize(tree.totalSize)}
          </p>
          {hasDraft && (
            <Badge variant="warning" className="text-xs">
              {t('draftUncommitted')}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {readOnlyNotice}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCompareOpen(true)}
          >
            <FileDiff className="mr-2 h-4 w-4" />
            {tc('compare')}
          </Button>
          {importButtons}
          {editButtons}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        {/* File tree sidebar */}
        <Card className="lg:col-span-1">
          <CardContent className="max-h-[70vh] overflow-auto p-2">
            {rootNode &&
              sortedChildren(rootNode).map((child) => (
                <TreeNodeRow
                  key={child.path}
                  node={child}
                  depth={0}
                  selectedPath={selectedPath}
                  dirtyPaths={new Set(dirtyFiles.keys())}
                  onSelect={setSelectedPath}
                />
              ))}
          </CardContent>
        </Card>

        {/* Content pane */}
        <Card className="lg:col-span-3">
          <CardContent className="p-0">
            {selectedPath === null ? (
              <div className="py-12 text-center text-sm text-fg-muted">
                {selectedFileHint}
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between border-b border-border px-4 py-2">
                  <span className="font-mono text-sm text-fg-secondary">
                    {selectedPath}
                    {dirtyFiles.has(selectedPath) && (
                      <span className="ml-2 text-warning-fg">●</span>
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    {canEdit && (
                      <>
                        <Button
                          aria-label={tc('rename')}
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setRenameTo(selectedPath)
                            setRenameDialogOpen(true)
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          aria-label={tc('delete')}
                          variant="ghost"
                          size="sm"
                          onClick={handleDeleteFile}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger-fg" />
                        </Button>
                      </>
                    )}
                    {fileContent && (
                      <span className="text-xs text-fg-subtle">
                        {formatSize(fileContent.size)}
                      </span>
                    )}
                  </div>
                </div>
                {isLoadingFile ? (
                  <div className="py-12 text-center text-sm text-fg-muted">
                    {t('loadingFile')}
                  </div>
                ) : fileFailed ? (
                  <div className="py-12 text-center text-sm text-danger-fg">
                    {t('fileLoadFailed')}
                  </div>
                ) : fileContent?.isBinary ? (
                  <div className="py-12 text-center text-sm text-fg-muted">
                    {t('binaryPreviewUnavailable', {
                      size: formatSize(fileContent.size),
                    })}
                  </div>
                ) : fileContent ? (
                  <CodeEditor
                    content={
                      dirtyFiles.get(fileContent.path) ?? fileContent.content
                    }
                    path={fileContent.path}
                    readOnly={!canEdit}
                    onChange={(doc) => markDirty(fileContent.path, doc)}
                  />
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Commit dialog */}
      <Dialog open={commitDialogOpen} onOpenChange={setCommitDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('commitSourceChanges')}</DialogTitle>
          </DialogHeader>
          <Textarea
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            placeholder={t('commitMessagePlaceholder')}
            rows={3}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCommitDialogOpen(false)}
              disabled={isCommitting}
            >
              {tc('cancel')}
            </Button>
            <Button
              onClick={handleCommit}
              disabled={isCommitting || !commitMessage.trim()}
            >
              {isCommitting ? t('committing') : tc('commit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New file dialog */}
      <Dialog open={newFileDialogOpen} onOpenChange={setNewFileDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tc('newFile')}</DialogTitle>
          </DialogHeader>
          <Input
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            placeholder="src/module.c"
            className="font-mono"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setNewFileDialogOpen(false)}
            >
              {tc('cancel')}
            </Button>
            <Button onClick={handleCreateFile} disabled={!newFilePath.trim()}>
              {tc('create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename dialog */}
      <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('renameFileTitle', { path: selectedPath ?? '' })}
            </DialogTitle>
          </DialogHeader>
          <Input
            value={renameTo}
            onChange={(e) => setRenameTo(e.target.value)}
            className="font-mono"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRenameDialogOpen(false)}
            >
              {tc('cancel')}
            </Button>
            <Button onClick={handleRename} disabled={!renameTo.trim()}>
              {tc('rename')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revision compare dialog */}
      <Dialog
        open={compareOpen}
        onOpenChange={(open) => {
          setCompareOpen(open)
          // Reset the chosen side on close so neither read stays enabled
          // behind a dialog nobody is looking at.
          if (!open) setCompareFrom(null)
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{tc('compareRevisions')}</DialogTitle>
          </DialogHeader>
          {!compareFrom ? (
            <VersionPicker
              versions={versions}
              isLoading={isLoadingVersions}
              isError={versionsFailed}
              onPick={setCompareFrom}
            />
          ) : diffFailed ? (
            <p className="py-6 text-center text-sm text-danger-fg">
              {t('compareFailed', { revision: compareFrom.revision })}
            </p>
          ) : !compareChanges ? (
            <p className="py-6 text-center text-sm text-fg-muted">
              {t('computingDiff')}
            </p>
          ) : compareChanges.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-muted">
              {t('noSourceDifferences', {
                revision: compareFrom.revision,
              })}
            </p>
          ) : (
            <div className="max-h-[50vh] space-y-1 overflow-auto">
              {compareChanges.map((change) => (
                <button
                  key={change.path}
                  type="button"
                  onClick={() =>
                    setDiffTarget({
                      itemId,
                      path: change.path,
                      oldHash: change.oldHash ?? null,
                      newHash: change.newHash ?? null,
                      oldLabel: tc('revisionWithValue', {
                        revision: compareFrom.revision,
                      }),
                      newLabel: tc('thisVersion'),
                    })
                  }
                  className="flex w-full items-center gap-2 rounded px-3 py-1.5 text-left text-sm hover:bg-surface-muted"
                >
                  <Badge
                    variant={DIFF_STATUS_VARIANT[change.status]}
                    className="w-20 justify-center text-xs"
                  >
                    {tc(change.status)}
                  </Badge>
                  <span className="truncate font-mono">{change.path}</span>
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Per-file line diff */}
      <SourceDiffDialog
        target={diffTarget}
        onClose={() => setDiffTarget(null)}
      />
    </div>
  )
}
