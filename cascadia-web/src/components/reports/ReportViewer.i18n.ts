// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    exportFailed: 'Failed to export report',
    exportCsv: 'Export CSV',
    totalRows: 'Total Rows',
    executionTime: 'Execution Time',
    activeFilters: 'Active Filters',
    executingReport: 'Executing report...',
    noDataDescription: 'No data found matching the report criteria.',
    showingResults: 'Showing {{shown}} of {{total}} results',
    moreResultsSuffix: ' (more results available)',
    reportDetails: 'Report Details',
    configuredCount: '{{count}} configured',
    sortOrder: 'Sort Order',
    activeFiltersLabel: 'Active Filters:',
    emptyValue: '(empty)',
    sortOrderLabel: 'Sort Order:',
  },
  'zh-CN': {
    exportFailed: '导出报表失败',
    exportCsv: '导出 CSV',
    totalRows: '总行数',
    executionTime: '执行时间',
    activeFilters: '生效的筛选条件',
    executingReport: '正在执行报表...',
    noDataDescription: '未找到符合报表条件的数据。',
    showingResults: '显示 {{shown}} / {{total}} 条结果',
    moreResultsSuffix: '（还有更多结果）',
    reportDetails: '报表详情',
    configuredCount: '已配置 {{count}} 项',
    sortOrder: '排序顺序',
    activeFiltersLabel: '生效的筛选条件：',
    emptyValue: '（空）',
    sortOrderLabel: '排序顺序：',
  },
} as const

export const reportViewer_i18n_namespace = bundle(
  'reports.reportViewer',
  messages,
)

declare global {
  interface I18nResources {
    'reports.reportViewer': typeof messages.en
  }
}
