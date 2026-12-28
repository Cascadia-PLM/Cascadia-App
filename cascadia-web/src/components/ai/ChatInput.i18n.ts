// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    defaultPlaceholder: 'Ask a question or request an action...',
    stopGeneration: 'Stop generation',
    searchShortcut: 'Search (Ctrl+Enter)',
    sendMessage: 'Send message',
  },
  'zh-CN': {
    defaultPlaceholder: '提出问题或请求操作...',
    stopGeneration: '停止生成',
    searchShortcut: '搜索（Ctrl+Enter）',
    sendMessage: '发送消息',
  },
} as const

export const chatInput_i18n_namespace = bundle('components.ai.input', messages)

declare global {
  interface I18nResources {
    'components.ai.input': typeof messages.en
  }
}
