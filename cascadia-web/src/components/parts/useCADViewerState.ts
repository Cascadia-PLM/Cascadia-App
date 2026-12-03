// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { pickDefaultCadFile } from '@cascadia/commons/vault/cad-model-choice'
import { useCADViewerKeyboard } from './useCADViewerKeyboard'
import type { CADModelStats, CADViewerHandle } from './CADViewer'
import type {
  BackgroundPreset,
  MaterialPreset,
  ProjectionMode,
  RenderMode,
  StandardView,
} from './CADViewerTypes'
import type { CADFileEntry } from './cad-types'
import { itemCadFilesQuery } from '@/query/options/item-files'

/** Shared empty, so "no files yet" is the same array on every render. */
const NO_FILES: Array<CADFileEntry> = []

/**
 * Everything the 3D viewer needs to be driven, in one place.
 *
 * PartDetail held ten pieces of state, two refs, a fetch-in-effect, a
 * fullscreen listener and a keyboard-shortcut memo for this — a third of its
 * hooks, none of which the rest of the page reads. Extracting the state rather
 * than only the markup is what makes the section component a rendering
 * concern; the alternative is threading eleven props down and eleven setters
 * back up.
 *
 * The file list is a query, not a `fetch` in an effect, so an upload
 * invalidating `files` refreshes it — previously the list reloaded only when
 * the item or the version context changed, so a newly uploaded model did not
 * appear until the page was left and returned to.
 */
export interface CADViewerState {
  /** Every viewable CAD file reachable from the item, direct or inherited. */
  files: Array<CADFileEntry>
  /** The file the viewer is showing, or null when there is nothing to show. */
  selectedFile: CADFileEntry | null
  selectFile: (file: CADFileEntry) => void
  /**
   * Show a file by id, falling back to a minimal entry when it is not in
   * `files` — the file browser can open a model the CAD list does not carry.
   */
  showFile: (fileId: string, fileName: string) => void

  showViewer: boolean
  setShowViewer: (show: boolean) => void

  /** How the model is drawn; the presets are shaded, shaded + feature edges, wireframe. */
  renderMode: RenderMode
  setRenderMode: (mode: RenderMode) => void
  /** Camera projection. */
  projection: ProjectionMode
  toggleProjection: () => void
  /** Download a PNG of the current view. */
  snapshot: () => void
  showGrid: boolean
  toggleGrid: () => void
  /** Two-point distance measurement mode. */
  measureMode: boolean
  toggleMeasure: () => void
  /** Part subtrees hidden in the viewer, by glTF node key. */
  hiddenNodeKeys: Array<string>
  /** When set, only this part's subtree (and its ancestors) is visible. */
  soloNodeKey: string | null
  hideNode: (nodeKey: string) => void
  showOnlyNode: (nodeKey: string) => void
  showAllNodes: () => void
  fullscreen: boolean
  toggleFullscreen: () => void
  background: BackgroundPreset
  setBackground: (preset: BackgroundPreset) => void
  material: MaterialPreset
  setMaterial: (preset: MaterialPreset) => void

  modelStats: Partial<CADModelStats>
  onModelLoad: (stats: CADModelStats) => void

  viewerRef: React.RefObject<CADViewerHandle | null>
  containerRef: React.RefObject<HTMLDivElement | null>

  resetView: () => void
  download: () => void

  /** Bumped to bust the thumbnail image cache after an upload or a delete. */
  thumbnailVersion: number
  bumpThumbnail: () => void
  /** Re-read the CAD file list — after an upload, a delete or a check-in. */
  refreshFiles: () => void
}

export function useCADViewerState({
  itemId,
  branchId,
  mainBranchId,
  enabled,
}: {
  itemId: string | undefined
  branchId: string | undefined
  mainBranchId: string | undefined
  /** False in create mode, where there is no item to have files. */
  enabled: boolean
}): CADViewerState {
  const queryClient = useQueryClient()
  const options = useMemo(
    () =>
      itemCadFilesQuery<CADFileEntry>(
        itemId,
        { branchId, mainBranchId },
        enabled,
      ),
    [itemId, branchId, mainBranchId, enabled],
  )
  // The shared empty matters: `files` is a dependency of the selection effect
  // below, and a fresh `[]` on every render would run that effect (and enqueue
  // a `setSelectedFile`) after every commit while the query has no data.
  const { data: files = NO_FILES } = useQuery(options)

  const [selectedFile, setSelectedFile] = useState<CADFileEntry | null>(null)
  const [modelStats, setModelStats] = useState<Partial<CADModelStats>>({})
  const [showViewer, setShowViewer] = useState(true)
  const [renderMode, setRenderMode] = useState<RenderMode>('shaded')
  const [projection, setProjection] = useState<ProjectionMode>('perspective')
  const [showGrid, setShowGrid] = useState(false)
  const [measureMode, setMeasureMode] = useState(false)
  const [hiddenNodeKeys, setHiddenNodeKeys] = useState<Array<string>>([])
  const [soloNodeKey, setSoloNodeKey] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [background, setBackground] = useState<BackgroundPreset>('dark')
  const [material, setMaterial] = useState<MaterialPreset>('default')
  const [thumbnailVersion, setThumbnailVersion] = useState(0)

  const viewerRef = useRef<CADViewerHandle>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Follow the file list: keep the user's choice while it is still present,
  // otherwise pick the best default — by the rule the server also applies
  // when it resolves a part to its model for an assembly step.
  useEffect(() => {
    setSelectedFile((current) => {
      if (current && files.some((f) => f.id === current.id)) return current
      return pickDefaultCadFile(files)
    })
  }, [files])

  const showFile = useCallback(
    (fileId: string, fileName: string) => {
      const existing = files.find((f) => f.id === fileId)
      setSelectedFile(
        existing ?? {
          id: fileId,
          fileName,
          fileType: fileName.toLowerCase().split('.').pop() || '',
          isPrimaryModel: false,
          hasColors: false,
          source: 'direct',
          sourceItemId: itemId ?? '',
          sourceItemNumber: null,
        },
      )
      setShowViewer(true)
    },
    [files, itemId],
  )

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    if (document.fullscreenElement) document.exitFullscreen()
    else container.requestFullscreen()
  }, [])

  // The browser owns fullscreen state — Escape exits without telling us.
  useEffect(() => {
    const onChange = () => {
      setFullscreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleWireframe = useCallback(() => {
    setRenderMode((prev) => (prev === 'wireframe' ? 'shaded' : 'wireframe'))
  }, [])
  const toggleProjection = useCallback(() => {
    setProjection((prev) =>
      prev === 'perspective' ? 'orthographic' : 'perspective',
    )
  }, [])
  const snapshot = useCallback(() => {
    viewerRef.current?.snapshot()
  }, [])
  const toggleGrid = useCallback(() => {
    setShowGrid((prev) => !prev)
  }, [])
  const hideNode = useCallback((nodeKey: string) => {
    setSoloNodeKey(null)
    setHiddenNodeKeys((previous) =>
      previous.includes(nodeKey) ? previous : [...previous, nodeKey],
    )
  }, [])
  const showOnlyNode = useCallback((nodeKey: string) => {
    setHiddenNodeKeys([])
    setSoloNodeKey(nodeKey)
  }, [])
  const showAllNodes = useCallback(() => {
    setHiddenNodeKeys([])
    setSoloNodeKey(null)
  }, [])
  // Visibility belongs to the model on screen; a different file starts whole.
  useEffect(() => {
    setHiddenNodeKeys([])
    setSoloNodeKey(null)
  }, [selectedFile?.id])

  const keyboardActions = useMemo(
    () => ({
      resetView: () => viewerRef.current?.resetView(),
      toggleWireframe,
      toggleFullscreen,
      toggleGrid,
      setView: (view: StandardView) => viewerRef.current?.setView(view),
    }),
    [toggleFullscreen, toggleWireframe, toggleGrid],
  )

  useCADViewerKeyboard(
    containerRef,
    keyboardActions,
    showViewer && !!selectedFile,
  )

  const download = useCallback(() => {
    if (selectedFile) {
      window.open(`/api/v1/files/${selectedFile.id}/download`, '_blank')
    }
  }, [selectedFile])

  const refreshFiles = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: options.queryKey })
  }, [queryClient, options.queryKey])

  return {
    files,
    selectedFile,
    selectFile: setSelectedFile,
    showFile,
    showViewer,
    setShowViewer,
    renderMode,
    setRenderMode,
    projection,
    toggleProjection,
    snapshot,
    showGrid,
    toggleGrid,
    measureMode,
    toggleMeasure: () => {
      setMeasureMode((mode) => !mode)
    },
    hiddenNodeKeys,
    soloNodeKey,
    hideNode,
    showOnlyNode,
    showAllNodes,
    fullscreen,
    toggleFullscreen,
    background,
    setBackground,
    material,
    setMaterial,
    modelStats,
    onModelLoad: setModelStats,
    viewerRef,
    containerRef,
    resetView: () => viewerRef.current?.resetView(),
    download,
    thumbnailVersion,
    bumpThumbnail: () => {
      setThumbnailVersion((v) => v + 1)
    },
    refreshFiles,
  }
}
