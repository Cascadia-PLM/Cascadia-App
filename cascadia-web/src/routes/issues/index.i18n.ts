// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Issues',
    createIssue: 'Create Issue',
    deleteTitle: 'Delete Issue',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    deletedTitle: 'Issue deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
    deleteFailed: 'Failed to delete issue',
  },
  'zh-CN': {
    title: '问题',
    createIssue: '创建问题',
    deleteTitle: '删除问题',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    deletedTitle: '问题已删除',
    deletedDescription: '{{itemNumber}} 已删除',
    deleteFailed: '删除问题失败',
  },
} as const

export const issuesIndex_i18n_namespace = bundle('issues.index', messages)

declare global {
  interface I18nResources {
    'issues.index': typeof messages.en
  }
}
