// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteIssue: 'Delete Issue',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    createNewIssue: 'Create New Issue',
    createSubtitle: 'Enter the details for the new issue',
    createIssue: 'Create Issue',
    titlePlaceholder: 'Issue title',
    descriptionPlaceholder: 'Detailed description of the issue',
    rootCauseResolution: 'Root Cause & Resolution',
    rootCausePlaceholder: 'Root cause analysis',
    resolutionPlaceholder: 'How the issue was resolved',
    categoryDesign: 'Design',
    categoryQuality: 'Quality',
    categoryCustomer: 'Customer',
    categorySafety: 'Safety',
    severityBadge: '{{severity}} Severity',
    priorityBadge: '{{priority}} Priority',
    reportedDate: 'Reported Date',
    resolvedDate: 'Resolved Date',
    associatedDesigns: 'Associated Designs',
    selectDesigns: 'Select designs...',
    associateDesignsHint: 'Optional: Associate with one or more designs',
    noDesignsAssociated: 'No designs associated',
    issueId: 'Issue ID',
    saveFirstForHistory: 'Save the issue first to view history',
  },
  'zh-CN': {
    deleteIssue: '删除问题',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    createNewIssue: '新建问题',
    createSubtitle: '输入新问题的详细信息',
    createIssue: '创建问题',
    titlePlaceholder: '问题标题',
    descriptionPlaceholder: '问题的详细描述',
    rootCauseResolution: '根本原因与解决方案',
    rootCausePlaceholder: '根本原因分析',
    resolutionPlaceholder: '问题是如何解决的',
    categoryDesign: '设计',
    categoryQuality: '质量',
    categoryCustomer: '客户',
    categorySafety: '安全',
    severityBadge: '{{severity}} 严重程度',
    priorityBadge: '{{priority}} 优先级',
    reportedDate: '报告日期',
    resolvedDate: '解决日期',
    associatedDesigns: '关联设计空间',
    selectDesigns: '选择设计空间...',
    associateDesignsHint: '可选：关联一个或多个设计空间',
    noDesignsAssociated: '未关联设计空间',
    issueId: '问题 ID',
    saveFirstForHistory: '先保存问题以查看历史',
  },
} as const

export const issueDetail_i18n_namespace = bundle('issues.issueDetail', messages)

declare global {
  interface I18nResources {
    'issues.issueDetail': typeof messages.en
  }
}
