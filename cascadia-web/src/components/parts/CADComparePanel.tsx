// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ArrowUpDown, Eye, EyeOff, Loader2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@/i18n'
import { cadComparePanel_i18n_namespace } from './CADComparePanel.i18n'
import type { CADCompareSlot } from './CADViewer'
import type { ModelVersionEntry, ModelVersionFile } from '@/query'
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

/**
 * What one side of the comparison is showing, and how.
 *
 * Version and file are chosen separately and independently per side: a
 * version says *which* context's geometry, the file says *which model* of
 * that context — a part version can carry several viewable models (an STL
 * and a colored GLB, a simplified rep, a model on a linked CAD Document).
 */
export interface CompareSlotSelection {
  /** `ModelVersionEntry.key`, or null when no version is picked yet */
  versionKey: string | null
  /** Vault file id within that version, or null when it has no model */
  fileId: string | null
  color: string
  /** 0..1 */
  opacity: number
  visible: boolean
}

interface CADComparePanelProps {
  /** Versions of this part's master, from itemModelVersionsQuery */
  versions: Array<ModelVersionEntry>
  isLoading: boolean
  a: CompareSlotSelection
  b: CompareSlotSelection
  onChange: (slot: CADCompareSlot, next: CompareSlotSelection) => void
  onSwap: () => void
  onClose: () => void
}

/**
 * Tints offered per side. Chosen to stay apart from each other in both hue
 * and lightness, so a pair still reads as two models on either viewer
 * background and under red-green color vision deficiency.
 */
export const COMPARE_COLOR_CHOICES = [
  '#3b82f6',
  '#f97316',
  '#10b981',
  '#d946ef',
  '#eab308',
  '#06b6d4',
  '#f43f5e',
  '#94a3b8',
] as const

/** Human label for a version entry in the comparison picker. */
export function modelVersionLabel(entry: ModelVersionEntry): string {
  const t = i18n.getFixedT(null, cadComparePanel_i18n_namespace)
  if (entry.kind === 'branch') {
    const branchName = (entry.branch?.name ?? t('branch')).replace(
      /^(eco|workspace|release)\//,
      '',
    )
    const name = entry.branch?.changeOrderNumber ?? branchName
    const qualifier =
      entry.branch?.branchType === 'workspace'
        ? t('workspace')
        : t('inWorkQualifier')
    return `${name} (${qualifier})`
  }
  return entry.kind === 'current'
    ? t('current', { revision: entry.revision })
    : t('revState', { revision: entry.revision, state: entry.state })
}

/** Human label for one viewable model within a version. */
export function modelFileLabel(file: ModelVersionFile): string {
  const from = file.sourceItemNumber ? ` (${file.sourceItemNumber})` : ''
  return `${file.fileName}${from}`
}

/** Find the entry a slot points at, and the file within it. */
export function resolveSlot(
  versions: Array<ModelVersionEntry>,
  slot: CompareSlotSelection,
): { entry: ModelVersionEntry | null; file: ModelVersionFile | null } {
  const entry = versions.find((v) => v.key === slot.versionKey) ?? null
  if (!entry) return { entry: null, file: null }
  const file = entry.files.find((f) => f.id === slot.fileId) ?? null
  return { entry, file }
}

function ColorPicker({
  color,
  label,
  onChange,
}: {
  color: string
  label: string
  onChange: (color: string) => void
}) {
  const { t } = useTranslation(cadComparePanel_i18n_namespace)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className="h-5 w-5 shrink-0 rounded-full border border-border-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ backgroundColor: color }}
        />
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        <div className="grid grid-cols-4 gap-1.5">
          {COMPARE_COLOR_CHOICES.map((choice) => (
            <button
              key={choice}
              type="button"
              aria-label={choice}
              title={choice}
              onClick={() => onChange(choice)}
              className={`h-6 w-6 rounded-full border ${
                choice.toLowerCase() === color.toLowerCase()
                  ? 'border-fg ring-2 ring-offset-1 ring-ring ring-offset-surface'
                  : 'border-border-strong'
              }`}
              style={{ backgroundColor: choice }}
            />
          ))}
        </div>
        <label className="mt-2 flex items-center gap-2 text-xs text-fg-secondary">
          {t('custom')}
          <input
            type="color"
            value={color}
            onChange={(e) => onChange(e.target.value)}
            className="h-6 w-10 cursor-pointer rounded border border-border-strong bg-transparent"
          />
        </label>
      </PopoverContent>
    </Popover>
  )
}

/** One side of the comparison: version, file, color, visibility, opacity. */
function CompareSlot({
  slot,
  selection,
  versions,
  onChange,
}: {
  slot: CADCompareSlot
  selection: CompareSlotSelection
  versions: Array<ModelVersionEntry>
  onChange: (next: CompareSlotSelection) => void
}) {
  const { t } = useTranslation(cadComparePanel_i18n_namespace)
  const { entry, file } = resolveSlot(versions, selection)
  const branchEntries = versions.filter((v) => v.kind === 'branch')
  const revisionEntries = versions.filter((v) => v.kind !== 'branch')

  // Picking a version picks that version's default model with it, so a side
  // is never left half-chosen; the file select then refines it.
  const selectVersion = (key: string) => {
    const next = versions.find((v) => v.key === key)
    onChange({
      ...selection,
      versionKey: key,
      fileId: next?.files.at(0)?.id ?? null,
    })
  }

  const renderVersion = (v: ModelVersionEntry) => (
    <SelectItem
      key={v.key}
      value={v.key}
      disabled={v.files.length === 0}
      className="text-xs"
    >
      {modelVersionLabel(v)}
      {v.files.length === 0 ? t('no3dModel') : ''}
    </SelectItem>
  )

  const directFiles = entry?.files.filter((f) => f.source === 'direct') ?? []
  const docFiles = entry?.files.filter((f) => f.source === 'cad_doc') ?? []

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <ColorPicker
          color={selection.color}
          label={t('colorForSide', { side: slot })}
          onChange={(color) => onChange({ ...selection, color })}
        />
        <span className="flex-1 text-xs font-semibold text-fg-secondary">
          {t('side', { side: slot })}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={file === null}
          onClick={() =>
            onChange({ ...selection, visible: !selection.visible })
          }
          title={
            selection.visible
              ? t('hideSide', { side: slot })
              : t('showSide', { side: slot })
          }
        >
          {selection.visible ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>

      <Select value={selection.versionKey ?? ''} onValueChange={selectVersion}>
        <SelectTrigger
          aria-label={t('version')}
          className="w-full h-8 text-xs"
          data-testid={`cad-compare-version-${slot}`}
        >
          <SelectValue placeholder={t('pickVersion')} />
        </SelectTrigger>
        <SelectContent>
          {branchEntries.length > 0 && (
            <SelectGroup>
              <SelectLabel>{t('inWork')}</SelectLabel>
              {branchEntries.map(renderVersion)}
            </SelectGroup>
          )}
          {revisionEntries.length > 0 && (
            <SelectGroup>
              <SelectLabel>{t('revisions')}</SelectLabel>
              {revisionEntries.map(renderVersion)}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>

      <Select
        value={selection.fileId ?? ''}
        disabled={!entry || entry.files.length === 0}
        onValueChange={(fileId) => onChange({ ...selection, fileId })}
      >
        <SelectTrigger
          aria-label={t('file')}
          className="w-full h-8 text-xs"
          data-testid={`cad-compare-file-${slot}`}
        >
          <SelectValue
            placeholder={entry ? t('noModel') : t('pickVersionFirst')}
          />
        </SelectTrigger>
        <SelectContent>
          {directFiles.length > 0 && (
            <SelectGroup>
              <SelectLabel>{t('onThisPart')}</SelectLabel>
              {directFiles.map((f) => (
                <SelectItem key={f.id} value={f.id} className="text-xs">
                  {f.fileName}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          {docFiles.length > 0 && (
            <SelectGroup>
              <SelectLabel>{t('onLinkedDocs')}</SelectLabel>
              {docFiles.map((f) => (
                <SelectItem key={f.id} value={f.id} className="text-xs">
                  {modelFileLabel(f)}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>

      <div className="flex items-center gap-2">
        <span className="text-[11px] text-fg-muted shrink-0">
          {t('opacity')}
        </span>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={Math.round(selection.opacity * 100)}
          onChange={(e) =>
            onChange({ ...selection, opacity: Number(e.target.value) / 100 })
          }
          disabled={!selection.visible || file === null}
          className="flex-1 h-1.5 cursor-pointer accent-accent disabled:opacity-40"
          aria-label={t('sideOpacity', { side: slot })}
        />
        <span className="w-8 text-right text-[11px] tabular-nums text-fg-muted">
          {Math.round(selection.opacity * 100)}%
        </span>
      </div>
    </div>
  )
}

/**
 * Floating panel inside the 3D viewer for comparing two models of the same
 * part.
 *
 * Both sides are picked the same way and neither is privileged: choose a
 * version — released revision, superseded revision, or the working copy on
 * any active ECO/workspace/release branch — then the model within it, then
 * the color and translucency it is drawn in. The viewer renders exactly what
 * the two sides name, so what is on screen is always what the panel says.
 */
export function CADComparePanel({
  versions,
  isLoading,
  a,
  b,
  onChange,
  onSwap,
  onClose,
}: CADComparePanelProps) {
  const { t } = useTranslation(cadComparePanel_i18n_namespace)
  const withModels = versions.filter((v) => v.files.length > 0)
  const sameFile =
    a.fileId !== null && a.fileId === b.fileId ? t('sameFile') : null

  return (
    <div className="absolute bottom-4 right-4 z-20 w-80 bg-surface/90 backdrop-blur-sm rounded-lg shadow-lg border border-border p-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-fg-secondary">
          {t('compareVersions')}
        </p>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={onSwap}
            title={t('swapSides')}
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={onClose}
            title={t('closeComparison')}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-fg" />
          <p className="text-xs text-fg-secondary">{t('loadingVersions')}</p>
        </div>
      ) : withModels.length === 0 ? (
        <p className="text-xs text-fg-secondary">{t('noVersions')}</p>
      ) : (
        <>
          <CompareSlot
            slot="A"
            selection={a}
            versions={versions}
            onChange={(next) => onChange('A', next)}
          />
          <div className="border-t border-border" />
          <CompareSlot
            slot="B"
            selection={b}
            versions={versions}
            onChange={(next) => onChange('B', next)}
          />
          {withModels.length === 1 && (
            <p className="text-xs text-fg-secondary">{t('onlyOneVersion')}</p>
          )}
          {sameFile && <p className="text-xs text-warning-fg">{sameFile}</p>}
        </>
      )}
    </div>
  )
}
