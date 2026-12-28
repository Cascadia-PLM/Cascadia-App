// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    taskNumber: 'Task Number',
    taskName: 'Task Name',
    namePlaceholder: 'Implement user authentication',
    descriptionPlaceholder: 'Detailed task description...',
    stateBacklog: 'Backlog',
    stateToDo: 'To Do',
    stateInProgress: 'In Progress',
    stateInReview: 'In Review',
    stateDone: 'Done',
    stateCancelled: 'Cancelled',
    projectId: 'Project ID',
    projectIdHelp: 'UUID of the project this task belongs to',
    assignee: 'Assignee',
    assigneeHelp: 'UUID of the assigned user',
    dueDate: 'Due Date',
    estimatedHours: 'Estimated Hours',
    actualHours: 'Actual Hours',
    tagsHelp: 'Comma-separated tags',
    updateTask: 'Update Task',
    createTask: 'Create Task',
  },
  'zh-CN': {
    taskNumber: '任务编号',
    taskName: '任务名称',
    namePlaceholder: '实现用户认证',
    descriptionPlaceholder: '任务的详细描述...',
    stateBacklog: '待办池',
    stateToDo: '待办',
    stateInProgress: '进行中',
    stateInReview: '评审中',
    stateDone: '已完成',
    stateCancelled: '已取消',
    projectId: '项目 ID',
    projectIdHelp: '此任务所属项目的 UUID',
    assignee: '负责人',
    assigneeHelp: '被指派用户的 UUID',
    dueDate: '截止日期',
    estimatedHours: '预计工时',
    actualHours: '实际工时',
    tagsHelp: '逗号分隔的标签',
    updateTask: '更新任务',
    createTask: '创建任务',
  },
} as const

export const taskForm_i18n_namespace = bundle('tasks.taskForm', messages)

declare global {
  interface I18nResources {
    'tasks.taskForm': typeof messages.en
  }
}
