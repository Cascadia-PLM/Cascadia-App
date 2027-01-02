// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Task updated',
    updatedDescription: '{{itemNumber}} has been updated successfully',
    deletedTitle: 'Task deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
  },
  'zh-CN': {
    updatedTitle: '任务已更新',
    updatedDescription: '{{itemNumber}} 已更新',
    deletedTitle: '任务已删除',
    deletedDescription: '{{itemNumber}} 已删除',
  },
} as const

export const taskDetailRoute_i18n_namespace = bundle('tasks.detail', messages)

declare global {
  interface I18nResources {
    'tasks.detail': typeof messages.en
  }
}
