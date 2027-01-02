// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    itemNumber: 'Item Number',
  },
  'zh-CN': {
    itemNumber: '对象编号',
  },
} as const

export const itemNumberField_i18n_namespace = bundle(
  'items.itemNumberField',
  messages,
)

declare global {
  interface I18nResources {
    'items.itemNumberField': typeof messages.en
  }
}
