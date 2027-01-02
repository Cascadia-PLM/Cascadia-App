// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    taskBoard: 'Task board',
    noTasks: 'No tasks',
    hoursEstimated: '{{hours}}h estimated',
  },
  'zh-CN': {
    taskBoard: '任务看板',
    noTasks: '暂无任务',
    hoursEstimated: '预计 {{hours}} 工时',
  },
} as const

export const kanbanBoard_i18n_namespace = bundle('tasks.kanbanBoard', messages)

declare global {
  interface I18nResources {
    'tasks.kanbanBoard': typeof messages.en
  }
}
