// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { cadViewerSurface_i18n_namespace } from './CADViewerSurface.i18n'

import { CADViewer } from './CADViewer'
import { CADViewerToolbar } from './CADViewerToolbar'
import { CADPartTree } from './CADPartTree'
import { CADSelectionCaption, CADSelectionMenu } from './CADSelectionOverlay'
import { CADNodeLinkDialog } from './CADNodeLinkDialog'
import type { CADPartTreeVisibility } from './CADPartTree'
import type { CADComparison } from './CADViewer'
import type { CADFileEntry } from './cad-types'
import type { CADSelectionState } from './useCADSelectionState'
import type { CADViewerState } from './useCADViewerState'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/ContextMenu'

/**
 * The viewport itself: the focusable container, its floating toolbar, and the
 * canvas that draws the model.
 *
 * Extracted from `PartCADSection` when the design and program pages grew
 * viewers of their own. The three differ only in how they arrive at a file —
 * a part's own attachments, a top-level part picked out of a design's
 * structure, a design picked out of a program — and in nothing below that
 * choice, so the choosing stays with the caller and the drawing lives here.
 */
export function CADViewerSurface({
  viewer,
  file,
  comparison = null,
  selection,
  onError,
  children,
}: {
  viewer: CADViewerState
  /**
   * The model to draw. Passed rather than read off `viewer.selectedFile` so
   * the caller does the narrowing once, where it already decides whether
   * there is anything to show.
   */
  file: CADFileEntry
  comparison?: CADComparison | null
  /**
   * Which part of an assembly model is selected, when the caller has a BOM to
   * resolve parts against. Omitted by the design and program viewers, which
   * show a model without the part context that would give a node meaning —
   * and the viewer then does no picking at all.
   */
  selection?: CADSelectionState
  onError: (error: unknown, options: { title: string }) => void
  /** Overlays drawn inside the viewport — the comparison panel, today. */
  children?: React.ReactNode
}) {
  const { t } = useTranslation(cadViewerSurface_i18n_namespace)
  const [isLinkDialogOpen, setLinkDialogOpen] = useState(false)
  // The part tree is an overlay, not a layout column: opening it must not
  // resize the canvas (the tree is navigated while the model stays in frame).
  const [isPartTreeOpen, setPartTreeOpen] = useState(false)
  const canShowPartTree = selection?.selectable ?? false

  const visibility: CADPartTreeVisibility = {
    hiddenNodeKeys: viewer.hiddenNodeKeys,
    soloNodeKey: viewer.soloNodeKey,
    onHide: viewer.hideNode,
    onShowOnly: viewer.showOnlyNode,
    onShowAll: viewer.showAllNodes,
  }

  const body = (
    <div
      ref={viewer.containerRef}
      className={`relative ${viewer.fullscreen ? 'h-screen' : 'h-[500px]'}`}
      tabIndex={0}
    >
      <CADViewerToolbar
        renderMode={viewer.renderMode}
        projection={viewer.projection}
        showGrid={viewer.showGrid}
        isFullscreen={viewer.fullscreen}
        partTreeOpen={isPartTreeOpen}
        canShowPartTree={canShowPartTree}
        backgroundPreset={viewer.background}
        materialPreset={viewer.material}
        polygonCount={viewer.modelStats.polygonCount}
        hasEmbeddedColors={file.hasColors && file.fileType === 'glb'}
        onResetView={viewer.resetView}
        onRenderModeChange={viewer.setRenderMode}
        onToggleProjection={viewer.toggleProjection}
        onTogglePartTree={() => setPartTreeOpen((open) => !open)}
        onToggleGrid={viewer.toggleGrid}
        onToggleFullscreen={viewer.toggleFullscreen}
        measureMode={viewer.measureMode}
        onToggleMeasure={viewer.toggleMeasure}
        onBackgroundChange={viewer.setBackground}
        onMaterialChange={viewer.setMaterial}
        onDownload={viewer.download}
        onSnapshot={viewer.snapshot}
      />
      <CADViewer
        ref={viewer.viewerRef}
        fileUrl={`/api/v1/files/${file.id}/download`}
        fileType={file.fileType}
        fileName={file.fileName}
        renderMode={viewer.renderMode}
        projection={viewer.projection}
        showGrid={viewer.showGrid}
        backgroundPreset={viewer.background}
        materialPreset={viewer.material}
        hasEmbeddedColors={file.hasColors && file.fileType === 'glb'}
        comparison={comparison}
        measureEnabled={viewer.measureMode}
        hiddenNodeKeys={viewer.hiddenNodeKeys}
        soloNodeKey={viewer.soloNodeKey}
        selectedNodeKey={selection?.selectedNodeKey ?? null}
        onNodeSelect={selection?.selectable ? selection.select : undefined}
        onLoad={viewer.onModelLoad}
        onError={(error) => onError(error, { title: t('loadFailed') })}
        onComparisonError={(error) =>
          onError(error, { title: t('compareLoadFailed') })
        }
      />
      {selection?.selectable && <CADSelectionCaption selection={selection} />}
      {isPartTreeOpen && selection?.selectable && (
        <CADPartTree
          selection={selection}
          visibility={visibility}
          onClose={() => setPartTreeOpen(false)}
        />
      )}
      {children}
    </div>
  )

  // The context menu is mounted only for a model with parts to act on, so a
  // right-click on a single part still gets the browser's own menu — the one
  // that can save the image or inspect the canvas.
  if (!selection?.selectable) return body

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{body}</ContextMenuTrigger>
        <CADSelectionMenu
          selection={selection}
          onRelink={() => setLinkDialogOpen(true)}
          visibility={visibility}
        />
      </ContextMenu>
      <CADNodeLinkDialog
        selection={selection}
        open={isLinkDialogOpen}
        onOpenChange={setLinkDialogOpen}
      />
    </>
  )
}
