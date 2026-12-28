// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { useMemo, useState } from 'react'
import { Columns3, CornerDownRight } from 'lucide-react'
import { cadStructureTable_i18n_namespace } from './CadStructureTable.i18n'
import { flattenStructureRows } from './structure-files'
import type {
  CadFileStructure,
  CadFileStructureRow,
} from '@cascadia/commons/vault/file-structure'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { i18n } from '@/i18n'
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

const MISSING = '\u2014'

/**
 * Property keys the CAD capture already carries for library/standard parts.
 * They are the columns a BOM reviewer expects to see; every other property
 * key found in the snapshot is available from the Columns menu but hidden by
 * default, so an unfamiliar drawing never floods the table with one column
 * per custom property.
 */
const DEFAULT_PROPERTY_KEYS = [
  'Subcategory',
  'Size',
  'Thickness',
  'Standard',
  'Material',
] as const

type ColumnKind =
  | 'name'
  | 'class'
  | 'qty'
  | 'type'
  | 'property'
  | 'cadName'
  | 'line'
  | 'itemNumber'
  | 'itemName'

interface StructureColumn {
  id: string
  label: string
  kind: ColumnKind
  propertyKey?: string
  hideable: boolean
  defaultVisible: boolean
  width?: string
  align?: 'left' | 'center' | 'right'
}

function classLabel(kind: CadFileStructureRow['class']): string {
  const t = i18n.getFixedT(null, cadStructureTable_i18n_namespace)
  return t(kind)
}

const CLASS_STYLE: Record<CadFileStructureRow['class'], string> = {
  external: 'border-border-strong text-fg-secondary',
  library: 'border-accent text-accent-fg',
  local: 'border-warning-border text-warning-fg',
}

/** A string property value, or null when the row has none / an empty one. */
function propertyText(row: CadFileStructureRow, key: string): string | null {
  const value = row.properties?.[key]
  if (value === undefined) return null
  const text = value
  return text.trim() === '' ? null : text
}

function quantityText(row: CadFileStructureRow): string {
  const quantity = Number.isInteger(row.quantity)
    ? row.quantity.toLocaleString('en-US')
    : String(row.quantity)
  return row.unit ? `${quantity} ${row.unit}` : quantity
}

function columnText(
  row: CadFileStructureRow,
  column: StructureColumn,
): string | null {
  switch (column.kind) {
    case 'name':
      return row.label
    case 'class':
      return classLabel(row.class)
    case 'qty':
      return quantityText(row)
    case 'type':
      return propertyText(row, 'Type')
    case 'property':
      return column.propertyKey ? propertyText(row, column.propertyKey) : null
    case 'cadName':
      return row.name
    case 'line':
      return row.cadLine?.trim() ? row.cadLine : null
    case 'itemNumber':
      return row.itemNumber?.trim() ? row.itemNumber : null
    case 'itemName':
      return row.itemName?.trim() ? row.itemName : null
  }
}

/**
 * Columns for one snapshot: the row's own identity first, then the CAD
 * class/quantity/type, then the drawing's property keys (well-known keys in a
 * stable order, then first-appearance order), then the connector fields that
 * are useful but not BOM columns by default (CAD block name, line number and
 * matched item).
 */
export function buildStructureColumns(
  snapshot: CadFileStructure,
): Array<StructureColumn> {
  const presentProperties: Array<string> = []
  const seen = new Set<string>()
  for (const row of snapshot.rows) {
    for (const key of Object.keys(row.properties ?? {})) {
      if (key === 'Type' || seen.has(key)) continue
      seen.add(key)
      presentProperties.push(key)
    }
  }
  const hasType = snapshot.rows.some(
    (row) => propertyText(row, 'Type') !== null,
  )
  const orderedProperties = [
    ...DEFAULT_PROPERTY_KEYS.filter((key) => seen.has(key)),
    ...presentProperties.filter(
      (key) => !(DEFAULT_PROPERTY_KEYS as ReadonlyArray<string>).includes(key),
    ),
  ]

  const t = i18n.getFixedT(null, cadStructureTable_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)
  const columns: Array<StructureColumn> = [
    {
      id: 'name',
      label: tc('name'),
      kind: 'name',
      hideable: false,
      defaultVisible: true,
      width: '20rem',
    },
    {
      id: 'class',
      label: t('class'),
      kind: 'class',
      hideable: true,
      defaultVisible: true,
      width: '6rem',
    },
    {
      id: 'qty',
      label: t('qty'),
      kind: 'qty',
      hideable: true,
      defaultVisible: true,
      width: '6.5rem',
      align: 'right',
    },
  ]
  if (hasType) {
    columns.push({
      id: 'type',
      label: tc('type'),
      kind: 'type',
      hideable: true,
      defaultVisible: true,
      width: '7rem',
    })
  }
  for (const key of orderedProperties) {
    columns.push({
      id: `property:${key}`,
      label: key,
      kind: 'property',
      propertyKey: key,
      hideable: true,
      defaultVisible: (DEFAULT_PROPERTY_KEYS as ReadonlyArray<string>).includes(
        key,
      ),
      width: '8rem',
    })
  }
  columns.push(
    {
      id: 'cadName',
      label: t('cadName'),
      kind: 'cadName',
      hideable: true,
      defaultVisible: false,
      width: '12rem',
    },
    {
      id: 'line',
      label: t('line'),
      kind: 'line',
      hideable: true,
      defaultVisible: false,
      width: '4rem',
    },
    {
      id: 'itemNumber',
      label: t('itemNumber'),
      kind: 'itemNumber',
      hideable: true,
      defaultVisible: false,
      width: '8rem',
    },
    {
      id: 'itemName',
      label: t('itemName'),
      kind: 'itemName',
      hideable: true,
      defaultVisible: false,
      width: '12rem',
    },
  )
  return columns
}

function renderCell(
  row: CadFileStructureRow,
  depth: number,
  column: StructureColumn,
) {
  const text = columnText(row, column)
  const missing = text === null
  const display = text ?? MISSING

  if (column.kind === 'name') {
    return (
      <div
        className="flex min-w-0 items-center gap-1.5"
        style={{ paddingLeft: depth * 16 }}
        data-row-key={row.rowKey}
        data-depth={depth}
      >
        {depth > 0 ? (
          <CornerDownRight
            className="h-3 w-3 shrink-0 text-fg-subtle"
            aria-hidden="true"
          />
        ) : null}
        <span
          className="truncate font-medium text-fg"
          title={
            row.name !== row.label ? `${row.label} (${row.name})` : row.label
          }
        >
          {display}
        </span>
        {row.name !== row.label ? (
          <span
            className="truncate text-[11px] text-fg-subtle"
            title={row.name}
          >
            {row.name}
          </span>
        ) : null}
      </div>
    )
  }
  if (column.kind === 'class') {
    return (
      <Badge variant="outline" className={`text-xs ${CLASS_STYLE[row.class]}`}>
        {display}
      </Badge>
    )
  }
  if (column.kind === 'qty') {
    return (
      <span className="text-xs tabular-nums text-fg-secondary">{display}</span>
    )
  }
  if (column.kind === 'type') {
    if (missing) {
      return <span className="text-xs text-fg-subtle">{MISSING}</span>
    }
    return (
      <Badge variant="outline" className="text-xs">
        {display}
      </Badge>
    )
  }
  return (
    <span
      className="block truncate text-xs text-fg-secondary"
      title={missing ? undefined : display}
    >
      {missing ? <span className="text-fg-subtle">{MISSING}</span> : display}
    </span>
  )
}

/**
 * The drawing's own BOM rows, as the connector captured them.
 *
 * Rows stay in the snapshot's pre-order (the only nesting the contract
 * carries); indentation is cosmetic and depth comes from `parentRowKey`.
 * Nothing here joins a row to a PDM item — the linked tree above is the PDM
 * BOM; this is the drawing's list, shown beside it. Columns are the same
 * shape as the linked tree's DataGrid plus the drawing's property columns;
 * sorting is off so a parent always remains above its children.
 */
export function CadStructureTable({
  snapshot,
}: {
  snapshot: CadFileStructure
}) {
  const { t } = useTranslation(cadStructureTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const rows = useMemo(() => flattenStructureRows(snapshot), [snapshot])
  const columns = useMemo(() => buildStructureColumns(snapshot), [snapshot])
  // User visibility overrides keyed by column id; unset means the column's
  // own default. Remounted by the caller when the selected file changes.
  const [visibility, setVisibility] = useState<Record<string, boolean>>({})
  const isVisible = (column: StructureColumn): boolean =>
    column.hideable ? (visibility[column.id] ?? column.defaultVisible) : true
  const visibleColumns = columns.filter(isVisible)

  const gridColumns: Array<DataGridColumn<(typeof rows)[number]>> =
    visibleColumns.map((column) => ({
      id: column.id,
      header: column.label,
      accessorFn: (entry) => columnText(entry.row, column),
      meta: { width: column.width, align: column.align },
      cell: ({ row }) =>
        renderCell(row.original.row, row.original.depth, column),
    }))

  const toggleColumn = (columnId: string) => {
    const column = columns.find((entry) => entry.id === columnId)
    if (!column?.hideable) return
    setVisibility((previous) => ({
      ...previous,
      [columnId]: !(previous[columnId] ?? column.defaultVisible),
    }))
  }

  return (
    <div className="space-y-1.5" data-testid="cad-structure-table">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-fg-subtle">
          {t('rows', { count: rows.length })}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs font-medium text-fg-muted"
              data-testid="cad-structure-columns"
            >
              <Columns3 className="mr-1 h-3.5 w-3.5" />
              {tc('columns')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-80 w-52 overflow-y-auto"
          >
            <DropdownMenuLabel className="text-xs font-normal text-fg-muted">
              {t('showColumns')}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {columns.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                checked={!column.hideable || isVisible(column)}
                disabled={!column.hideable}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={() => toggleColumn(column.id)}
              >
                {column.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DataGrid<(typeof rows)[number]>
        data={rows}
        columns={gridColumns}
        getRowId={(entry) => entry.row.rowKey}
        enablePagination={false}
        enableSorting={false}
        enableGlobalFilter={false}
        enableFiltering={false}
        enableExport={false}
        emptyMessage={t('noBomRows')}
      />
    </div>
  )
}
