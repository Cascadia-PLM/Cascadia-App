// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    dismissNotification: 'Dismiss notification',
  },
  'zh-CN': {
    dismissNotification: '关闭通知',
  },
} as const

export const toastContainer_i18n_namespace = bundle(
  'ui.toastContainer',
  messages,
)

declare global {
  interface I18nResources {
    'ui.toastContainer': typeof messages.en
  }
}
