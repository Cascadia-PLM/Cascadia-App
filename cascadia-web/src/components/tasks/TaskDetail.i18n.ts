// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteTask: 'Delete Task',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    createNewTask: 'Create New Task',
    createSubtitle: 'Enter the details for the new task',
    createTask: 'Create Task',
    priorityBadge: '{{priority}} Priority',
    namePlaceholder: 'Task name',
    descriptionPlaceholder: 'Task description',
    hours: 'hours',
    taskId: 'Task ID',
    saveFirstForHistory: 'Save the task first to view history',
  },
  'zh-CN': {
    deleteTask: '删除任务',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    createNewTask: '新建任务',
    createSubtitle: '输入新任务的详细信息',
    createTask: '创建任务',
    priorityBadge: '{{priority}} 优先级',
    namePlaceholder: '任务名称',
    descriptionPlaceholder: '任务描述',
    hours: '小时',
    taskId: '任务 ID',
    saveFirstForHistory: '先保存任务以查看历史',
  },
} as const

export const taskDetail_i18n_namespace = bundle('tasks.taskDetail', messages)

declare global {
  interface I18nResources {
    'tasks.taskDetail': typeof messages.en
  }
}
