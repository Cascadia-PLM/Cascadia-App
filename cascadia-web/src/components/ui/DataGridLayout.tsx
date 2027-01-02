// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useState } from 'react'
import { ChevronDown, ChevronUp, Columns3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { dataGridLayout_i18n_namespace } from './DataGridLayout.i18n'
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
  ColumnOrderState,
  ColumnSizingState,
  Header,
  Updater,
  VisibilityState,
} from '@tanstack/react-table'
import { common_i18n_namespace } from '@/i18n/common.i18n'

/** The narrowest and widest a column can be dragged or fitted to. */
export const MIN_COLUMN_WIDTH = 48
export const MAX_COLUMN_WIDTH = 800

/**
 * What a person changed about a grid's columns: widths, which are shown, and
 * their order. An empty order is the grid's own.
 */
interface GridLayout {
  sizing: ColumnSizingState
  visibility: VisibilityState
  order: ColumnOrderState
}

const EMPTY_LAYOUT: GridLayout = { sizing: {}, visibility: {}, order: [] }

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
    const { sizing, visibility, order } = stored as Record<string, unknown>
    return {
      order:
        Array.isArray(order) && order.every((id) => typeof id === 'string')
          ? order
          : [],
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
      Object.keys(layout.visibility).length === 0 &&
      layout.order.length === 0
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

  const setOrder = useCallback(
    (order: ColumnOrderState) => update((previous) => ({ ...previous, order })),
    [update],
  )

  const reset = useCallback(() => update(() => EMPTY_LAYOUT), [update])

  return {
    sizing: layout.sizing,
    visibility: layout.visibility,
    setSizing,
    setVisibility,
    order: layout.order,
    setOrder,
    reset,
    isCustomized:
      Object.keys(layout.sizing).length > 0 ||
      layout.order.length > 0 ||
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
  const { t } = useTranslation(dataGridLayout_i18n_namespace)
  const start = (event: React.MouseEvent | React.TouchEvent) => {
    onResizeStart()
    header.getResizeHandler()(event)
  }
  // A focusable separator is a control with a value: say the column's width,
  // so a screen reader reads it on focus and announces each arrow-key nudge.
  const width = header.getSize()
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('resizeColumn', { column: label })}
      aria-valuenow={width}
      aria-valuemin={MIN_COLUMN_WIDTH}
      aria-valuemax={MAX_COLUMN_WIDTH}
      aria-valuetext={t('resizeColumnValue', { width })}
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
      title={t('dragResizeTitle')}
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

/**
 * The grid's columns in display order: the saved order first, then any
 * column the saved order does not know (one added since) where the grid
 * declares it. A saved id that no longer exists is dropped.
 */
export function orderedColumnIds(
  declared: Array<string>,
  saved: ColumnOrderState,
): Array<string> {
  const known = new Set(declared)
  const placed = saved.filter((id) => known.has(id))
  const placedSet = new Set(placed)
  const result = [...placed]
  declared.forEach((id, index) => {
    if (placedSet.has(id)) return
    // After the nearest declared column before it that is already placed.
    const before = declared
      .slice(0, index)
      .reverse()
      .find((d) => result.includes(d))
    result.splice(before === undefined ? 0 : result.indexOf(before) + 1, 0, id)
  })
  return result
}

/** `ids` with `moved` taken out and put back at `to` (an index into the result). */
export function moveColumn(
  ids: Array<string>,
  moved: string,
  to: number,
): Array<string> {
  const rest = ids.filter((id) => id !== moved)
  const index = Math.max(0, Math.min(rest.length, to))
  return [...rest.slice(0, index), moved, ...rest.slice(index)]
}

interface ColumnChooserProps {
  /** In display order. */
  columns: Array<{ id: string; label: string; visible: boolean }>
  onToggle: (id: string, visible: boolean) => void
  /** Move a column one place earlier (-1) or later (+1). */
  onMove: (id: string, step: -1 | 1) => void
  onReset: () => void
  canReset: boolean
}

/**
 * The toolbar menu that shows, hides and orders columns and resets the
 * layout. Its move buttons are the keyboard way to reorder; dragging a
 * header is the pointer way.
 */
export function ColumnChooser({
  columns,
  onToggle,
  onMove,
  onReset,
  canReset,
}: ColumnChooserProps) {
  const { t } = useTranslation(dataGridLayout_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const shown = columns.filter((column) => column.visible).length
  const moveButton =
    'h-7 w-7 justify-center px-0 text-fg-muted data-[disabled]:opacity-30'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs text-fg-secondary"
        >
          <Columns3 className="h-3 w-3 mr-1" />
          {tc('columns')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
        {columns.map((column, index) => (
          <div key={column.id} className="flex items-center">
            <DropdownMenuCheckboxItem
              className="flex-1"
              checked={column.visible}
              // The last visible column stays: a grid with none has no way
              // back that a person would find.
              disabled={column.visible && shown === 1}
              onCheckedChange={(checked) => onToggle(column.id, checked)}
              // Keep the menu open, so several columns can be changed in a row.
              onSelect={(event) => event.preventDefault()}
            >
              {column.label}
            </DropdownMenuCheckboxItem>
            <DropdownMenuItem
              className={moveButton}
              aria-label={t('moveColumnEarlier', { column: column.label })}
              disabled={index === 0}
              onSelect={(event) => {
                event.preventDefault()
                onMove(column.id, -1)
              }}
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </DropdownMenuItem>
            <DropdownMenuItem
              className={moveButton}
              aria-label={t('moveColumnLater', { column: column.label })}
              disabled={index === columns.length - 1}
              onSelect={(event) => {
                event.preventDefault()
                onMove(column.id, 1)
              }}
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </DropdownMenuItem>
          </div>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!canReset} onSelect={onReset}>
          {t('resetColumns')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
