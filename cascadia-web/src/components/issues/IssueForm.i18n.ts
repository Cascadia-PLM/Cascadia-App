// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    titlePlaceholder: 'Brief title describing the issue',
    descriptionPlaceholder: 'Detailed description of the issue...',
    selectCategory: 'Select category',
    categoryDesign: 'Design',
    categoryQuality: 'Quality',
    categoryCustomer: 'Customer',
    categorySafety: 'Safety',
    stateOpen: 'Open',
    stateInProgress: 'In Progress',
    statePending: 'Pending',
    stateResolved: 'Resolved',
    stateVerified: 'Verified',
    stateClosed: 'Closed',
    stateCancelled: 'Cancelled',
    assignedToHelp: 'UUID of the assigned user',
    rootCausePlaceholder: 'Root cause analysis...',
    resolutionPlaceholder: 'How the issue was resolved...',
    updateIssue: 'Update Issue',
    createIssue: 'Create Issue',
  },
  'zh-CN': {
    titlePlaceholder: '简要描述问题',
    descriptionPlaceholder: '问题的详细描述...',
    selectCategory: '选择类别',
    categoryDesign: '设计',
    categoryQuality: '质量',
    categoryCustomer: '客户',
    categorySafety: '安全',
    stateOpen: '待处理',
    stateInProgress: '进行中',
    statePending: '待定',
    stateResolved: '已解决',
    stateVerified: '已验证',
    stateClosed: '已关闭',
    stateCancelled: '已取消',
    assignedToHelp: '被指派用户的 UUID',
    rootCausePlaceholder: '根本原因分析...',
    resolutionPlaceholder: '问题是如何解决的...',
    updateIssue: '更新问题',
    createIssue: '创建问题',
  },
} as const

export const issueForm_i18n_namespace = bundle('issues.issueForm', messages)

declare global {
  interface I18nResources {
    'issues.issueForm': typeof messages.en
  }
}
