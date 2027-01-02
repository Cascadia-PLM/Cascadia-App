// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Tasks',
    kanban: 'Kanban',
    list: 'List',
    createTask: 'Create Task',
    updateFailed: 'Failed to update task',
    deleteTitle: 'Delete Task',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    deletedTitle: 'Task deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
    deleteFailed: 'Failed to delete task',
  },
  'zh-CN': {
    title: '任务',
    kanban: '看板',
    list: '列表',
    createTask: '创建任务',
    updateFailed: '更新任务失败',
    deleteTitle: '删除任务',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    deletedTitle: '任务已删除',
    deletedDescription: '{{itemNumber}} 已删除',
    deleteFailed: '删除任务失败',
  },
} as const

export const tasksIndex_i18n_namespace = bundle('tasks.index', messages)

declare global {
  interface I18nResources {
    'tasks.index': typeof messages.en
  }
}
