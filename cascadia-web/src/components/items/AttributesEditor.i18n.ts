// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    noCustomAttributes:
      'No custom attributes defined. Add attributes to store additional metadata on this item.',
    customAttributes: 'Custom Attributes',
    key: 'Key',
    value: 'Value',
    structuredTitle:
      'Structured value — edit it where it is written, or remove it here',
    addAttribute: 'Add Attribute',
  },
  'zh-CN': {
    noCustomAttributes:
      '未定义自定义属性。添加属性以在此对象上存储额外元数据。',
    customAttributes: '自定义属性',
    key: '键',
    value: '值',
    structuredTitle: '结构化值 — 请在写入处编辑，或在此移除',
    addAttribute: '添加属性',
  },
} as const

export const attributesEditor_i18n_namespace = bundle(
  'items.attributesEditor',
  messages,
)

declare global {
  interface I18nResources {
    'items.attributesEditor': typeof messages.en
  }
}
