// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteReportTitle: 'Delete Report',
    deleteReportDescription:
      'Are you sure you want to delete "{{name}}"? This action cannot be undone.',
    deleteReportFailed: 'Failed to delete report',
    title: 'Reports',
    subtitle: 'Create and manage custom reports',
    createReport: 'Create Report',
    totalReports: 'Total Reports',
    publicReports: 'Public Reports',
    privateReports: 'Private Reports',
    itemTypes: 'Item Types',
    noReportsYet: 'No reports yet',
    noReportsDescription: 'Get started by creating your first report.',
    itemTypePart: 'Parts',
    itemTypeDocument: 'Documents',
    itemTypeChangeOrder: 'Change Orders',
    itemTypeProject: 'Projects',
    itemTypeRequirement: 'Requirements',
    itemTypeTask: 'Tasks',
    reportsForType: '{{type}} Reports',
    reportCount_one: '{{count}} report',
    reportCount_other: '{{count}} reports',
  },
  'zh-CN': {
    deleteReportTitle: '删除报表',
    deleteReportDescription: '确定要删除“{{name}}”吗？此操作无法撤销。',
    deleteReportFailed: '删除报表失败',
    title: '报表',
    subtitle: '创建和管理自定义报表',
    createReport: '创建报表',
    totalReports: '报表总数',
    publicReports: '公开报表',
    privateReports: '私有报表',
    itemTypes: '对象类型',
    noReportsYet: '还没有报表',
    noReportsDescription: '从创建第一份报表开始吧。',
    itemTypePart: '零件',
    itemTypeDocument: '文档',
    itemTypeChangeOrder: '工程变更单',
    itemTypeProject: '项目',
    itemTypeRequirement: '需求',
    itemTypeTask: '任务',
    reportsForType: '{{type}}报表',
    reportCount_one: '{{count}} 份报表',
    reportCount_other: '{{count}} 份报表',
  },
} as const

export const reportsList_i18n_namespace = bundle('routes.reports', messages)

declare global {
  interface I18nResources {
    'routes.reports': typeof messages.en
  }
}
