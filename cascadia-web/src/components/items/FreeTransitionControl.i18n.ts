// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    transitionFailed: 'Transition failed',
    transitionTo: 'Transition to {{state}}',
  },
  'zh-CN': {
    transitionFailed: '状态转换失败',
    transitionTo: '转换到 {{state}}',
  },
} as const

export const freeTransitionControl_i18n_namespace = bundle(
  'items.freeTransition',
  messages,
)

declare global {
  interface I18nResources {
    'items.freeTransition': typeof messages.en
  }
}
