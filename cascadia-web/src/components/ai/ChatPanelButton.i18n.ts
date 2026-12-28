// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    closeChat: 'Close Cascadia Chat',
    openChat: 'Open Cascadia Chat',
  },
  'zh-CN': {
    closeChat: '关闭 Cascadia 聊天',
    openChat: '打开 Cascadia 聊天',
  },
} as const

export const chatPanelButton_i18n_namespace = bundle(
  'components.ai.panelButton',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.panelButton': typeof messages.en
  }
}
