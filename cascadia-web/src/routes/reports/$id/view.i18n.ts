// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    editReport: 'Edit Report',
  },
  'zh-CN': {
    editReport: '编辑报表',
  },
} as const

export const reportViewRoute_i18n_namespace = bundle(
  'routes.reportView',
  messages,
)

declare global {
  interface I18nResources {
    'routes.reportView': typeof messages.en
  }
}
