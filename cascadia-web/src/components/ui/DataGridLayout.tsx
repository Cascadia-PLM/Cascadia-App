// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useState } from 'react'
import { Columns3 } from 'lucide-react'
import { Button } from './Button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './DropdownMenu'
import type {
  ColumnSizingState,
  Header,
  Updater,
  VisibilityState,
} from '@tanstack/react-table'

/** The narrowest and widest a column can be dragged or fitted to. */
export const MIN_COLUMN_WIDTH = 48
export const MAX_COLUMN_WIDTH = 800

/** What a person changed about a grid's columns: widths and which are shown. */
interface GridLayout {
  sizing: ColumnSizingState
  visibility: VisibilityState
}

const EMPTY_LAYOUT: GridLayout = { sizing: {}, visibility: {} }

const storageKey = (layoutKey: string) => `cascadia:grid-layout:${layoutKey}`

function isRecordOf<T>(
  value: unknown,
  isValue: (entry: unknown) => entry is T,
): value is Record<string, T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(isValue)
  )
}

function readLayout(layoutKey: string | undefined): GridLayout {
  if (!layoutKey) return EMPTY_LAYOUT
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(storageKey(layoutKey)) ?? 'null',
    )
    if (typeof stored !== 'object' || stored === null) return EMPTY_LAYOUT
    const { sizing, visibility } = stored as Record<string, unknown>
    return {
      sizing: isRecordOf(sizing, (v): v is number => typeof v === 'number')
        ? sizing
        : {},
      visibility: isRecordOf(
        visibility,
        (v): v is boolean => typeof v === 'boolean',
      )
        ? visibility
        : {},
    }
  } catch {
    // Storage is unavailable or holds something else: start from the default.
    return EMPTY_LAYOUT
  }
}

function writeLayout(layoutKey: string | undefined, layout: GridLayout) {
  if (!layoutKey) return
  try {
    const isDefault =
      Object.keys(layout.sizing).length === 0 &&
      Object.keys(layout.visibility).length === 0
    if (isDefault) window.localStorage.removeItem(storageKey(layoutKey))
    else
      window.localStorage.setItem(storageKey(layoutKey), JSON.stringify(layout))
  } catch {
    // Storage is unavailable: the layout lasts for this visit only.
  }
}

function resolve<T>(updater: Updater<T>, previous: T): T {
  return typeof updater === 'function'
    ? (updater as (old: T) => T)(previous)
    : updater
}

/**
 * Column widths and visibility for one grid.
 *
 * With a `layoutKey` the layout is kept in this browser's local storage under
 * that key, so a list looks the same on the next visit. Without one it lasts
 * until the grid unmounts.
 */
export function useGridLayout(layoutKey: string | undefined) {
  const [layout, setLayout] = useState(() => readLayout(layoutKey))

  const update = useCallback(
    (change: (previous: GridLayout) => GridLayout) => {
      setLayout((previous) => {
        const next = change(previous)
        writeLayout(layoutKey, next)
        return next
      })
    },
    [layoutKey],
  )

  const setSizing = useCallback(
    (updater: Updater<ColumnSizingState>) =>
      update((previous) => ({
        ...previous,
        sizing: resolve(updater, previous.sizing),
      })),
    [update],
  )

  const setVisibility = useCallback(
    (updater: Updater<VisibilityState>) =>
      update((previous) => ({
        ...previous,
        visibility: resolve(updater, previous.visibility),
      })),
    [update],
  )

  const reset = useCallback(() => update(() => EMPTY_LAYOUT), [update])

  return {
    sizing: layout.sizing,
    visibility: layout.visibility,
    setSizing,
    setVisibility,
    reset,
    isCustomized:
      Object.keys(layout.sizing).length > 0 ||
      Object.values(layout.visibility).some((visible) => !visible),
  }
}

export const clampWidth = (width: number) =>
  Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.ceil(width)))

/** The width every column of a rendered table has right now, by column id. */
export function measureColumnWidths(
  table: HTMLTableElement,
): ColumnSizingState {
  const widths: ColumnSizingState = {}
  for (const th of table.querySelectorAll<HTMLElement>('thead th[data-col]')) {
    const id = th.dataset.col
    if (id) widths[id] = Math.round(th.getBoundingClientRect().width)
  }
  return widths
}

/**
 * The width one column needs to show its widest value on this page in full.
 *
 * A cell is as wide as its column, so the cell says nothing about its content.
 * The content is measured instead: the DataGrid wraps every header and cell
 * in one element, and a range over that wrapper's children spans them at their
 * natural width even when the cell clips them.
 */
export function fitColumnWidth(table: HTMLTableElement, columnId: string) {
  const range = document.createRange()
  let widest = 0
  for (const cell of table.querySelectorAll<HTMLElement>(
    `[data-col="${CSS.escape(columnId)}"]`,
  )) {
    range.selectNodeContents(cell.firstElementChild ?? cell)
    const style = getComputedStyle(cell)
    widest = Math.max(
      widest,
      range.getBoundingClientRect().width +
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight),
    )
  }
  // One pixel of slack, so a width that rounds down does not clip the value.
  return clampWidth(widest + 1)
}

interface ColumnResizeHandleProps<T> {
  header: Header<T, unknown>
  label: string
  /** Called before a drag starts, so the grid can pin every column's width. */
  onResizeStart: () => void
  onFit: () => void
  onNudge: (delta: number) => void
}

/**
 * The drag handle on a column header's right edge. Drag to resize,
 * double-click to fit the content, or focus it and use the arrow keys.
 */
export function ColumnResizeHandle<T>({
  header,
  label,
  onResizeStart,
  onFit,
  onNudge,
}: ColumnResizeHandleProps<T>) {
  const start = (event: React.MouseEvent | React.TouchEvent) => {
    onResizeStart()
    header.getResizeHandler()(event)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      tabIndex={0}
      onMouseDown={start}
      onTouchStart={start}
      onDoubleClick={onFit}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          onNudge(event.key === 'ArrowLeft' ? -16 : 16)
        } else if (event.key === 'Enter') {
          event.preventDefault()
          onFit()
        }
      }}
      title="Drag to resize. Double-click to fit."
      className={
        'absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none select-none ' +
        'after:absolute after:inset-y-1 after:right-0 after:w-px after:bg-border-strong ' +
        'hover:after:w-0.5 hover:after:bg-accent focus-visible:outline-none ' +
        'focus-visible:after:w-0.5 focus-visible:after:bg-accent ' +
        (header.column.getIsResizing() ? 'after:w-0.5 after:bg-accent' : '')
      }
    />
  )
}

interface ColumnChooserProps {
  columns: Array<{ id: string; label: string; visible: boolean }>
  onToggle: (id: string, visible: boolean) => void
  onReset: () => void
  canReset: boolean
}

/** The toolbar menu that shows and hides columns and resets the layout. */
export function ColumnChooser({
  columns,
  onToggle,
  onReset,
  canReset,
}: ColumnChooserProps) {
  const shown = columns.filter((column) => column.visible).length
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs text-fg-secondary"
        >
          <Columns3 className="h-3 w-3 mr-1" />
          Columns
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
        {columns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column.id}
            checked={column.visible}
            // The last visible column stays: a grid with none has no way back
            // that a person would find.
            disabled={column.visible && shown === 1}
            onCheckedChange={(checked) => onToggle(column.id, checked)}
            // Keep the menu open, so several columns can be toggled in a row.
            onSelect={(event) => event.preventDefault()}
          >
            {column.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!canReset} onSelect={onReset}>
          Reset columns
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
