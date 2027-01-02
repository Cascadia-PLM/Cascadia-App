// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  formatOptionText,
  formatPartDesignation,
} from '@cascadia/commons/types/variants'
import { exportBomTree_i18n_namespace } from './exportBomTree.i18n'
import type { BOMTreeNode } from './types'
import { i18n } from '@/i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { downloadDatedCsv } from '@/utils/download'

interface ExportOptions {
  filename?: string
  includeChangeOrderFields?: boolean
}

interface FlattenedNode {
  level: number
  itemNumber: string
  name: string
  revision: string
  state: string
  itemType: string
  quantity?: number
  findNumber?: number
  referenceDesignator?: string
  option?: string
  targetMakeCode?: string
  designation: string
  designCode?: string
  isExternal?: boolean
  changeAction?: string | null
  isInEco?: boolean
}

/**
 * Recursively flattens a BOM tree into a flat array with level indicators
 */
function flattenBomTree(
  nodes: Array<BOMTreeNode>,
  level: number = 0,
): Array<FlattenedNode> {
  const result: Array<FlattenedNode> = []

  for (const node of nodes) {
    result.push({
      level,
      itemNumber: node.itemNumber,
      name: node.name ?? '',
      revision: node.revision,
      state: node.state,
      itemType: node.itemType,
      quantity: node.quantity,
      findNumber: node.findNumber,
      referenceDesignator: node.referenceDesignator ?? undefined,
      option: formatOptionText(node.option) || undefined,
      targetMakeCode: node.targetMakeCode ?? undefined,
      designation: formatPartDesignation({
        itemNumber: node.itemNumber,
        revision: node.revision,
        makeCode: node.targetMakeCode,
      }),
      designCode: node.designCode,
      isExternal: node.isExternal,
      changeAction: node.changeAction,
      isInEco: node.isInEco,
    })

    if (node.children && node.children.length > 0) {
      result.push(...flattenBomTree(node.children, level + 1))
    }
  }

  return result
}

/**
 * Escapes a value for CSV format
 */
function escapeCSV(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }
  const strValue = String(value)
  if (
    strValue.includes(',') ||
    strValue.includes('"') ||
    strValue.includes('\n')
  ) {
    return `"${strValue.replace(/"/g, '""')}"`
  }
  return strValue
}

/**
 * Exports a BOM tree to CSV and triggers download
 */
export function exportBomTreeToCsv(
  nodes: Array<BOMTreeNode>,
  options: ExportOptions = {},
): void {
  const {
    filename = 'bom-structure',
    includeChangeOrderFields: includeChangeOrderFields = false,
  } = options

  const t = i18n.getFixedT(null, exportBomTree_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)
  const flattened = flattenBomTree(nodes)

  // Build headers
  const headers: Array<string> = [
    tc('level'),
    tc('itemNumber'),
    t('designation'),
    tc('name'),
    tc('revision'),
    tc('lifecycleState'),
    tc('type'),
    tc('quantity'),
    t('findNumber'),
    t('referenceDesignator'),
    tc('option'),
    t('targetExecution'),
    tc('design'),
    t('external'),
  ]

  if (includeChangeOrderFields) {
    headers.push(t('inEco'), t('changeAction'))
  }

  // Build rows
  const rows = flattened.map((node) => {
    const row = [
      node.level,
      node.itemNumber,
      node.designation,
      node.name,
      node.revision,
      node.state,
      node.itemType,
      node.quantity ?? '',
      node.findNumber ?? '',
      node.referenceDesignator ?? '',
      node.option ?? '',
      node.targetMakeCode ?? '',
      node.designCode ?? '',
      node.isExternal ? tc('yes') : '',
    ]

    if (includeChangeOrderFields) {
      row.push(node.isInEco ? tc('yes') : '', node.changeAction ?? '')
    }

    return row.map(escapeCSV)
  })

  // Combine headers and rows
  const csvContent = [
    headers.join(','),
    ...rows.map((row) => row.join(',')),
  ].join('\n')

  downloadDatedCsv(csvContent, filename)
}

/**
 * Exports a flat list of affected items to CSV (for ECO table view)
 */
export function exportAffectedItemsToCsv(
  items: Array<{
    itemNumber?: string | null
    name?: string | null
    itemType?: string | null
    designCode?: string | null
    changeAction?: string | null
    currentRevision?: string | null
    currentState?: string | null
    targetRevision?: string | null
    targetState?: string | null
  }>,
  filename: string = 'affected-items',
): void {
  const t = i18n.getFixedT(null, exportBomTree_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)
  const headers = [
    tc('itemNumber'),
    tc('name'),
    tc('type'),
    tc('design'),
    t('changeAction'),
    t('currentRevision'),
    t('currentState'),
    t('targetRevision'),
    t('targetState'),
  ]

  const rows = items.map((item) => [
    escapeCSV(item.itemNumber ?? ''),
    escapeCSV(item.name ?? ''),
    escapeCSV(item.itemType ?? ''),
    escapeCSV(item.designCode ?? ''),
    escapeCSV(item.changeAction ?? ''),
    escapeCSV(item.currentRevision ?? ''),
    escapeCSV(item.currentState ?? ''),
    escapeCSV(item.targetRevision ?? ''),
    escapeCSV(item.targetState ?? ''),
  ])

  const csvContent = [
    headers.join(','),
    ...rows.map((row) => row.join(',')),
  ].join('\n')

  downloadDatedCsv(csvContent, filename)
}
