// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    searchReportsPlaceholder: 'Search reports...',
    searchDescriptionsPlaceholder: 'Search descriptions...',
    runReport: 'Run report',
    editReport: 'Edit report',
    deleteReportAction: 'Delete report',
    noReportsFound: 'No reports found',
    noReportsDescription: 'Create your first report to get started',
  },
  'zh-CN': {
    searchReportsPlaceholder: '搜索报表...',
    searchDescriptionsPlaceholder: '搜索描述...',
    runReport: '运行报表',
    editReport: '编辑报表',
    deleteReportAction: '删除报表',
    noReportsFound: '未找到报表',
    noReportsDescription: '创建第一份报表以开始',
  },
} as const

export const reportTable_i18n_namespace = bundle(
  'reports.reportTable',
  messages,
)

declare global {
  interface I18nResources {
    'reports.reportTable': typeof messages.en
  }
}
