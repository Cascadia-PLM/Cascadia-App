// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    estHours: 'Est. Hours',
    emptyMessage: 'No tasks found',
    emptyDescription: 'Create your first task to get started',
  },
  'zh-CN': {
    estHours: '预计工时',
    emptyMessage: '未找到任务',
    emptyDescription: '创建您的第一个任务以开始使用',
  },
} as const

export const taskTable_i18n_namespace = bundle('tasks.taskTable', messages)

declare global {
  interface I18nResources {
    'tasks.taskTable': typeof messages.en
  }
}
