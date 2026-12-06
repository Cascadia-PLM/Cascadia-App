// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  CAD_BOM_DEFAULT_COLUMNS,
  cadBomNumberText,
} from '@cascadia/commons/connectors/cad-bom'
import { Columns3 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CadBomRow } from '@cascadia/commons/connectors/cad-bom'
import type { ReactNode } from 'react'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import {
  Badge,
  Button,
  DataGrid,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui'

/**
 * The local CAD parts of an assembly, in the mainline `DataGrid`.
 *
 * The rows are the connector's `CAD_BOM` attribute — local parts that are not
 * (or not yet) Cascadia items, so there is no tree and nothing to expand. The
 * contract and the default column list come from
 * `@cascadia/commons/connectors/cad-bom`; everything here is presentation: the
 * column union, the cell text, the `Line` order it starts from, and the
 * Columns menu's visibility state.
 *
 * `DataGrid` has no column-visibility API, so the visible set is this
 * component's state and DataGrid receives the already-filtered `columns`
 * array. Sorting is DataGrid's (TanStack); the order it starts from is `Line`
 * order, which is the connector's own.
 */

/** Cell text where a row carries no value. */
const MISSING_CELL = '-'

/** Column id prefix for a dynamic `Properties` column. */
const PROPERTY_COLUMN_PREFIX = 'property:'

/**
 * `Properties` keys that already have a column of their own. The reference
 * connector writes the part type both top-level (`Type`) and inside the
 * mechanical properties (the bare name of `PartProperties/Type`); the Type
 * column reads either, so the dynamic union must not repeat it as a second
 * column.
 */
const RESERVED_PROPERTY_KEYS = new Set(['Type'])

/**
 * The shared default list's first entries are the fixed columns; the rest are
 * the mechanical properties the column union lists first and shows by default.
 * A key no row carries has no column at all, so the property part of the list
 * is a preference, not a guarantee.
 */
const [NAME_LABEL, TYPE_LABEL, QTY_LABEL, ...DEFAULT_PROPERTY_KEYS] =
  CAD_BOM_DEFAULT_COLUMNS

type CadBomColumnKind = 'name' | 'type' | 'qty' | 'property'

interface CadBomColumn {
  id: string
  label: string
  kind: CadBomColumnKind
  /** Set only on a `property` column. */
  propertyKey: string | null
  /** False only for Name: it is the row's identity, so it cannot be hidden. */
  hideable: boolean
  /** Whether the Columns menu shows it before the user changes anything. */
  defaultVisible: boolean
  /** Width for the DataGrid column's `meta`. */
  width: string
  align: 'left' | 'center'
}

/**
 * Name, Type and Qty, then one column per distinct `Properties` key.
 *
 * The property columns follow `CAD_BOM_DEFAULT_COLUMNS` first — that is the
 * default-visible set a workshop table needs — and then the remaining keys in
 * first appearance across the rows, so an unknown property still gets a column
 * but starts hidden and never displaces a known one.
 */
function buildColumns(rows: Array<CadBomRow>): Array<CadBomColumn> {
  const columns: Array<CadBomColumn> = [
    {
      id: 'name',
      label: NAME_LABEL,
      kind: 'name',
      propertyKey: null,
      hideable: false,
      defaultVisible: true,
      width: '220px',
      align: 'left',
    },
    {
      id: 'type',
      label: TYPE_LABEL,
      kind: 'type',
      propertyKey: null,
      hideable: true,
      defaultVisible: true,
      width: '90px',
      align: 'center',
    },
    {
      id: 'qty',
      label: QTY_LABEL,
      kind: 'qty',
      propertyKey: null,
      hideable: true,
      defaultVisible: true,
      width: '70px',
      align: 'center',
    },
  ]

  // First appearance is the connector's property order — the only statement
  // anyone made about it — and it is stable from one render to the next.
  const propertyKeys: Array<string> = []
  const seen = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row.Properties ?? {})) {
      if (seen.has(key) || RESERVED_PROPERTY_KEYS.has(key)) continue
      seen.add(key)
      propertyKeys.push(key)
    }
  }

  const defaultKeys = DEFAULT_PROPERTY_KEYS.filter((key) => seen.has(key))
  const defaultKeySet = new Set<string>(defaultKeys)
  const orderedKeys = [
    ...defaultKeys,
    ...propertyKeys.filter((key) => !defaultKeySet.has(key)),
  ]

  for (const key of orderedKeys) {
    columns.push({
      id: `${PROPERTY_COLUMN_PREFIX}${key}`,
      label: key,
      kind: 'property',
      propertyKey: key,
      hideable: true,
      defaultVisible: defaultKeySet.has(key),
      width: '120px',
      align: 'left',
    })
  }
  return columns
}

/** The column ids shown before the user opens the Columns menu. */
function defaultVisibleColumnIds(columns: Array<CadBomColumn>): Array<string> {
  return columns
    .filter((column) => column.defaultVisible)
    .map((column) => column.id)
}

/** The value behind one cell, or null where the row has none. */
function columnValue(row: CadBomRow, column: CadBomColumn): string | null {
  switch (column.kind) {
    case 'name':
      return row.CadName
    case 'type':
      // Older payloads carried `Type` only inside the property bag; read it
      // there when the dedicated field is absent, never inventing a value.
      return row.Type ?? row.Properties?.Type ?? null
    case 'qty':
      return row.Quantity ?? null
    case 'property':
      return column.propertyKey === null
        ? null
        : (row.Properties?.[column.propertyKey] ?? null)
  }
}

/** The connector writes `""` where it read nothing; that is not a value. */
function isMissing(value: string | null): boolean {
  return value === null || value.trim() === ''
}

/** Cell text: the display-formatted value, or the missing marker. */
function cellText(row: CadBomRow, column: CadBomColumn): string {
  const value = columnValue(row, column)
  if (value === null || value.trim() === '') return MISSING_CELL
  return cadBomNumberText(value)
}

/**
 * A stable, numeric-aware collator. It is created once because it is the
 * fallback comparison for every value: `"DN80"` sorts after `"DN8"` and `"10"`
 * after `"2"`, and plain strings compare case-insensitively.
 */
const collator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
})

/** A line the connector numbered reads as a number; anything else is text. */
function lineNumber(text: string): number | null {
  if (text.trim() === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

/**
 * `Line` order: numeric when both lines read as numbers, the collator
 * otherwise. The table starts from this order; DataGrid's own sorting state
 * takes over from there.
 */
function compareLines(a: CadBomRow, b: CadBomRow): number {
  const aLine = a.Line ?? ''
  const bLine = b.Line ?? ''
  const aNumber = lineNumber(aLine)
  const bNumber = lineNumber(bLine)
  if (aNumber !== null && bNumber !== null) return aNumber - bNumber
  return collator.compare(aLine, bLine)
}

/** One cell, rendered in the same tokens as the BOM tree's cells. */
function renderCell(row: CadBomRow, column: CadBomColumn): ReactNode {
  const text = cellText(row, column)
  const missing = isMissing(columnValue(row, column))

  if (column.kind === 'name') {
    return (
      <span className="font-medium text-slate-900 dark:text-white">{text}</span>
    )
  }
  if (column.kind === 'type') {
    if (missing) return <span className="text-xs text-slate-400">{text}</span>
    return (
      <Badge variant="outline" className="text-xs">
        {text}
      </Badge>
    )
  }
  if (column.kind === 'qty') {
    return <span className="text-xs text-slate-500">{text}</span>
  }
  return (
    <span
      className="text-xs text-slate-600 dark:text-slate-400"
      title={missing ? undefined : text}
    >
      {text}
    </span>
  )
}

/**
 * The row key: the connector's `Line` when it has one, the row's position
 * otherwise. Rows keep their identity between renders because the caller
 * parses them once per `attributes` value.
 */
function buildRowIds(rows: Array<CadBomRow>): Map<CadBomRow, string> {
  const ids = new Map<CadBomRow, string>()
  rows.forEach((row, index) => {
    const line = row.Line?.trim() ?? ''
    ids.set(row, line !== '' ? line : `row-${index}`)
  })
  return ids
}

export function CadBomTable({ rows }: { rows: Array<CadBomRow> }) {
  const columns = useMemo(() => buildColumns(rows), [rows])
  const rowIds = useMemo(() => buildRowIds(rows), [rows])
  const [visibleColumnIds, setVisibleColumnIds] = useState<Set<string>>(
    () => new Set(defaultVisibleColumnIds(columns)),
  )

  // Name is not hideable, so it survives an empty visible set; every other
  // column is shown only while its id is in the set.
  const visibleColumns = useMemo(
    () =>
      columns.filter(
        (column) => !column.hideable || visibleColumnIds.has(column.id),
      ),
    [columns, visibleColumnIds],
  )

  // DataGrid receives the rows in Line order; its own sorting state takes
  // over from there.
  const orderedRows = useMemo(() => [...rows].sort(compareLines), [rows])

  const gridColumns = useMemo<Array<DataGridColumn<CadBomRow>>>(
    () =>
      visibleColumns.map((column) => ({
        id: column.id,
        header: column.label,
        accessorFn: (row) => columnValue(row, column),
        meta: { width: column.width, align: column.align },
        cell: ({ row }) => renderCell(row.original, column),
      })),
    [visibleColumns],
  )

  const toggleColumn = (columnId: string) => {
    const column = columns.find((entry) => entry.id === columnId)
    // Name is the row identity; the menu disables it, and this guard makes
    // sure a stray event cannot hide it either.
    if (!column?.hideable) return
    setVisibleColumnIds((previous) => {
      const next = new Set(previous)
      if (next.has(columnId)) {
        next.delete(columnId)
      } else {
        next.add(columnId)
      }
      return next
    })
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-end">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs font-medium text-slate-500"
            >
              <Columns3 className="mr-1 h-3.5 w-3.5" />
              Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuLabel className="text-xs font-normal text-slate-500 dark:text-slate-400">
              Show columns
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {columns.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                checked={!column.hideable || visibleColumnIds.has(column.id)}
                disabled={!column.hideable}
                // Keep the menu open so several columns can be toggled.
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={() => toggleColumn(column.id)}
              >
                {column.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DataGrid<CadBomRow>
        data={orderedRows}
        columns={gridColumns}
        getRowId={(row) => rowIds.get(row) ?? row.CadName}
        enablePagination={false}
        enableGlobalFilter={false}
        enableFiltering={false}
        enableExport={false}
      />
    </div>
  )
}
