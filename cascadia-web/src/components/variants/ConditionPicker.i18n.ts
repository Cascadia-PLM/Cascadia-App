// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    noOptionFamiliesDeclared: 'No option families declared yet.',
  },
  'zh-CN': {
    noOptionFamiliesDeclared: '尚未声明选项类别。',
  },
} as const

export const conditionPicker_i18n_namespace = bundle(
  'variants.conditionPicker',
  messages,
)

declare global {
  interface I18nResources {
    'variants.conditionPicker': typeof messages.en
  }
}
