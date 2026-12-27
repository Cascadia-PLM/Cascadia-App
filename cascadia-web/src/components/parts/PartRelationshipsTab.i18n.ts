// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    saveFirst: 'Save the part first to manage relationships',
  },
  'zh-CN': {
    saveFirst: '请先保存零件以管理关系',
  },
} as const

export const partRelationshipsTab_i18n_namespace = bundle(
  'parts.relationshipsTab',
  messages,
)

declare global {
  interface I18nResources {
    'parts.relationshipsTab': typeof messages.en
  }
}
