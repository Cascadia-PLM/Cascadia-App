// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { cadViewerToolbar_i18n_namespace } from './CADViewerToolbar.i18n'

import {
  Aperture,
  Box,
  Camera,
  Download,
  Layers,
  ListTree,
  Maximize2,
  Minimize2,
  Paintbrush,
  RotateCcw,
  Ruler,
  Sun,
} from 'lucide-react'
import {
  BACKGROUND_PRESETS,
  MATERIAL_PRESETS,
  RENDER_MODE_LABELS,
} from './CADViewerTypes'
import type {
  BackgroundPreset,
  MaterialPreset,
  ProjectionMode,
  RenderMode,
} from './CADViewerTypes'
import { cn } from '@/utils'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui'

interface CADViewerToolbarProps {
  renderMode: RenderMode
  projection: ProjectionMode
  showGrid: boolean
  isFullscreen: boolean
  /** Whether the part-structure tree is open. */
  partTreeOpen: boolean
  /** False for models with no assembly structure — the toggle is then disabled. */
  canShowPartTree: boolean
  backgroundPreset: BackgroundPreset
  materialPreset: MaterialPreset
  polygonCount?: number
  /** Whether the loaded model has embedded colors (e.g. glTF with per-material colors) */
  hasEmbeddedColors?: boolean
  onResetView: () => void
  onRenderModeChange: (mode: RenderMode) => void
  onToggleProjection: () => void
  onTogglePartTree: () => void
  onToggleGrid: () => void
  onToggleFullscreen: () => void
  /** Two-point measurement mode. */
  measureMode: boolean
  onToggleMeasure: () => void
  onBackgroundChange: (preset: BackgroundPreset) => void
  onMaterialChange: (preset: MaterialPreset) => void
  onDownload?: () => void
  onSnapshot: () => void
}

function ToolbarButton({
  tooltip,
  active,
  disabled = false,
  onClick,
  control,
  children,
}: {
  tooltip: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  /** Stable hook for end-to-end probes. */
  control?: string
  children: React.ReactNode
}) {
  const button = (
    <Button
      aria-label={tooltip}
      aria-pressed={active}
      variant={active ? 'default' : 'ghost'}
      size="icon"
      className="h-7 w-7"
      onClick={onClick}
      disabled={disabled}
      data-cad-control={control}
    >
      {children}
    </Button>
  )
  return (
    <Tooltip>
      {/* A disabled button fires no pointer events, so the tooltip trigger is
          a focusable span wrapper — otherwise the "no structure" reason on a
          disabled toggle could never be read. */}
      <TooltipTrigger asChild>
        {disabled ? (
          <span tabIndex={0} className="inline-flex">
            {button}
          </span>
        ) : (
          button
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

function ToolbarDivider() {
  return <div className="w-px h-5 bg-surface-stronger mx-1" />
}

export function CADViewerToolbar({
  renderMode,
  projection,
  showGrid,
  isFullscreen,
  partTreeOpen,
  canShowPartTree,
  backgroundPreset,
  materialPreset,
  polygonCount,
  hasEmbeddedColors = false,
  onResetView,
  onRenderModeChange,
  onToggleProjection,
  onTogglePartTree,
  onToggleGrid,
  onToggleFullscreen,
  measureMode,
  onToggleMeasure,
  onBackgroundChange,
  onMaterialChange,
  onDownload,
  onSnapshot,
}: CADViewerToolbarProps) {
  const { t } = useTranslation(cadViewerToolbar_i18n_namespace)
  return (
    <TooltipProvider delayDuration={300}>
      <div
        className="absolute top-3 left-3 z-20 flex items-center gap-1 bg-surface/90 backdrop-blur-sm rounded-lg shadow-lg px-2 py-1.5 border border-border"
        data-testid="cad-viewer-toolbar"
      >
        {/* View Group */}
        <ToolbarButton tooltip={t('resetView')} onClick={onResetView}>
          <RotateCcw className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          tooltip={
            canShowPartTree
              ? partTreeOpen
                ? t('hidePartTree')
                : t('showPartTree')
              : t('noStructure')
          }
          active={partTreeOpen}
          disabled={!canShowPartTree}
          onClick={onTogglePartTree}
          control="part-tree"
        >
          <ListTree className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          tooltip={t('grid')}
          active={showGrid}
          onClick={onToggleGrid}
        >
          <Box className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarDivider />
        <ToolbarButton
          tooltip={measureMode ? t('exitMeasure') : t('measure')}
          active={measureMode}
          onClick={onToggleMeasure}
          control="measure"
        >
          <Ruler className="h-3.5 w-3.5" />
        </ToolbarButton>

        <ToolbarDivider />

        {/* Display Group */}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={t('background')}
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                >
                  <Sun className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {t('background')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{t('background')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={backgroundPreset}
              onValueChange={(v) => onBackgroundChange(v as BackgroundPreset)}
            >
              {(
                Object.entries(BACKGROUND_PRESETS) as Array<
                  [
                    BackgroundPreset,
                    (typeof BACKGROUND_PRESETS)[BackgroundPreset],
                  ]
                >
              ).map(([key, config]) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {config.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={t('material')}
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                >
                  <Paintbrush className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {t('material')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{t('material')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={materialPreset}
              onValueChange={(v) => onMaterialChange(v as MaterialPreset)}
            >
              {(
                Object.entries(MATERIAL_PRESETS) as Array<
                  [MaterialPreset, (typeof MATERIAL_PRESETS)[MaterialPreset]]
                >
              ).map(([key, config]) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  <span
                    className={cn(
                      'inline-block w-3 h-3 rounded-full mr-2 border border-border-strong',
                      key === 'default' &&
                        hasEmbeddedColors &&
                        // The red-green-blue swatch stands for per-part colours;
                        // it is a picture of colour, not a themed surface.
                        // eslint-disable-next-line local/no-raw-palette-class -- see above
                        'bg-gradient-to-br from-red-400 via-green-400 to-blue-400',
                    )}
                    style={{
                      backgroundColor:
                        key === 'default' && hasEmbeddedColors
                          ? undefined
                          : config.color,
                    }}
                  />
                  {key === 'default' && hasEmbeddedColors
                    ? t('originalColors')
                    : config.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <ToolbarDivider />

        {/* Render-mode + projection group */}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={t('renderMode')}
                  variant={renderMode === 'shaded' ? 'ghost' : 'default'}
                  size="icon"
                  className="h-7 w-7"
                  data-cad-control="render-mode"
                >
                  <Layers className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {t('renderModeLabel', { mode: RENDER_MODE_LABELS[renderMode] })}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{t('renderMode')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={renderMode}
              onValueChange={(v) => onRenderModeChange(v as RenderMode)}
            >
              {(
                Object.entries(RENDER_MODE_LABELS) as Array<
                  [RenderMode, string]
                >
              ).map(([mode, label]) => (
                <DropdownMenuRadioItem key={mode} value={mode}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <ToolbarButton
          tooltip={
            projection === 'orthographic' ? t('perspective') : t('orthographic')
          }
          active={projection === 'orthographic'}
          onClick={onToggleProjection}
          control="projection"
        >
          <Camera className="h-3.5 w-3.5" />
        </ToolbarButton>

        <ToolbarDivider />

        {/* Actions Group */}
        <ToolbarButton
          tooltip={t('snapshot')}
          onClick={onSnapshot}
          control="snapshot"
        >
          <Aperture className="h-3.5 w-3.5" />
        </ToolbarButton>
        {onDownload && (
          <ToolbarButton tooltip={t('download')} onClick={onDownload}>
            <Download className="h-3.5 w-3.5" />
          </ToolbarButton>
        )}
        <ToolbarButton
          tooltip={isFullscreen ? t('exitFullscreen') : t('fullscreen')}
          active={isFullscreen}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </ToolbarButton>

        {/* Stats */}
        {polygonCount != null && (
          <>
            <ToolbarDivider />
            <span className="text-[10px] text-fg-muted tabular-nums px-1">
              {polygonCount >= 1000
                ? `${(polygonCount / 1000).toFixed(1)}k`
                : polygonCount}{' '}
              {t('tris')}
            </span>
          </>
        )}
      </div>
    </TooltipProvider>
  )
}
