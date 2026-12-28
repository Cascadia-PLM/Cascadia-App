// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    send: 'Send',
  },
  'zh-CN': {
    send: '发送',
  },
} as const

export const dialogActions_i18n_namespace = bundle(
  'components.ai.dialogActions',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.dialogActions': typeof messages.en
  }
}
