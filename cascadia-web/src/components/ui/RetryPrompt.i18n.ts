// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    retrying: 'Retrying...',
  },
  'zh-CN': {
    retrying: '正在重试...',
  },
} as const

export const retryPrompt_i18n_namespace = bundle('ui.retryPrompt', messages)

declare global {
  interface I18nResources {
    'ui.retryPrompt': typeof messages.en
  }
}
