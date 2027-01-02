// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    issueNumberShort: 'Issue #',
    categoryDesign: 'Design',
    categoryQuality: 'Quality',
    categoryCustomer: 'Customer',
    categorySafety: 'Safety',
    emptyMessage: 'No issues found',
    emptyDescription: 'Create your first issue to get started',
  },
  'zh-CN': {
    issueNumberShort: '问题编号',
    categoryDesign: '设计',
    categoryQuality: '质量',
    categoryCustomer: '客户',
    categorySafety: '安全',
    emptyMessage: '未找到问题',
    emptyDescription: '创建您的第一个问题以开始使用',
  },
} as const

export const issueTable_i18n_namespace = bundle('issues.issueTable', messages)

declare global {
  interface I18nResources {
    'issues.issueTable': typeof messages.en
  }
}
