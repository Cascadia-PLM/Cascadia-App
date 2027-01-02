// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Task created',
    createdDescription: '{{itemNumber}} has been created successfully',
    createFailed: 'Failed to create task',
  },
  'zh-CN': {
    createdTitle: '任务已创建',
    createdDescription: '{{itemNumber}} 已创建',
    createFailed: '创建任务失败',
  },
} as const

export const taskNewRoute_i18n_namespace = bundle('tasks.new', messages)

declare global {
  interface I18nResources {
    'tasks.new': typeof messages.en
  }
}
