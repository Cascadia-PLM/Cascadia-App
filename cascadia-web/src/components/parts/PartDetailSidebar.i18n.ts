// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    partId: 'Part ID',
  },
  'zh-CN': {
    partId: '零件 ID',
  },
} as const

export const partDetailSidebar_i18n_namespace = bundle(
  'parts.detailSidebar',
  messages,
)

declare global {
  interface I18nResources {
    'parts.detailSidebar': typeof messages.en
  }
}
