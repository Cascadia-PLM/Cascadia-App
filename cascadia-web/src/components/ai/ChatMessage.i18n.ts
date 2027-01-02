// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    running: 'Running...',
    viewResults: 'View results',
    viewGraph: 'View graph',
    fillInDetails: 'Fill in details',
    seeSuggestedActions: 'See suggested actions',
    viewItemByNumber: 'View {{itemNumber}}',
    openDesignWorkspace: 'Open Design Workspace',
  },
  'zh-CN': {
    running: '运行中...',
    viewResults: '查看结果',
    viewGraph: '查看图',
    fillInDetails: '填写详情',
    seeSuggestedActions: '查看建议操作',
    viewItemByNumber: '查看 {{itemNumber}}',
    openDesignWorkspace: '打开设计工作区',
  },
} as const

export const chatMessage_i18n_namespace = bundle(
  'components.ai.message',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.message': typeof messages.en
  }
}
