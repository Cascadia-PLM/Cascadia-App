// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    issueNumber: 'Issue Number',
    issueTitle: 'Issue Title',
    titlePlaceholder: 'Brief title describing the issue',
    descriptionPlaceholder: 'Detailed description of the issue...',
    severity: 'Severity',
    selectCategory: 'Select category',
    categoryDesign: 'Design',
    categoryManufacturing: 'Manufacturing',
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
    assignedTo: 'Assigned To',
    assignedToHelp: 'UUID of the assigned user',
    rootCause: 'Root Cause',
    rootCausePlaceholder: 'Root cause analysis...',
    resolution: 'Resolution',
    resolutionPlaceholder: 'How the issue was resolved...',
    updateIssue: 'Update Issue',
    createIssue: 'Create Issue',
  },
  'zh-CN': {
    issueNumber: '问题编号',
    issueTitle: '问题标题',
    titlePlaceholder: '简要描述问题',
    descriptionPlaceholder: '问题的详细描述...',
    severity: '严重程度',
    selectCategory: '选择类别',
    categoryDesign: '设计',
    categoryManufacturing: '制造',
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
    assignedTo: '指派给',
    assignedToHelp: '被指派用户的 UUID',
    rootCause: '根本原因',
    rootCausePlaceholder: '根本原因分析...',
    resolution: '解决方案',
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
