// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    customAttributes: 'Custom Attributes',
    noAttributes: 'No custom attributes defined.',
    partId: 'Part ID',
  },
  'zh-CN': {
    customAttributes: '自定义属性',
    noAttributes: '未定义自定义属性。',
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
