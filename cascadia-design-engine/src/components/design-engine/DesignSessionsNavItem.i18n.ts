// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: { designSessions: 'Design Sessions' },
  'zh-CN': { designSessions: '设计会话' },
} as const

export const designSessionsNav_i18n_namespace = bundle(
  'designEngine.designSessions',
  messages,
)

declare global {
  interface I18nResources {
    'designEngine.designSessions': typeof messages.en
  }
}
