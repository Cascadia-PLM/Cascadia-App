// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    emptyDescription: 'Try adjusting your search or filters',
    collapseRow: 'Collapse row',
    expandRow: 'Expand row',
    dragMoveColumn: 'Drag to move this column',
    sortAscending: 'Sort ascending',
    sortDescending: 'Sort descending',
    clearSort: 'Clear sort',
    searchTable: 'Search table',
    clearSearch: 'Clear search',
    export: 'Export',
    rowsPerPage: 'Rows per page',
    goToFirstPage: 'Go to first page',
    goToPreviousPage: 'Go to previous page',
    goToNextPage: 'Go to next page',
    goToLastPage: 'Go to last page',
    pageOf: 'Page {{page}} of {{total}}',
  },
  'zh-CN': {
    emptyDescription: '请尝试调整搜索条件或筛选条件',
    collapseRow: '收起行',
    expandRow: '展开行',
    dragMoveColumn: '拖动以移动此列',
    sortAscending: '升序排序',
    sortDescending: '降序排序',
    clearSort: '清除排序',
    searchTable: '搜索表格',
    clearSearch: '清除搜索',
    export: '导出',
    rowsPerPage: '每页行数',
    goToFirstPage: '前往第一页',
    goToPreviousPage: '前往上一页',
    goToNextPage: '前往下一页',
    goToLastPage: '前往最后一页',
    pageOf: '第 {{page}} 页，共 {{total}} 页',
  },
} as const

export const dataGrid_i18n_namespace = bundle('ui.dataGrid', messages)

declare global {
  interface I18nResources {
    'ui.dataGrid': typeof messages.en
  }
}
