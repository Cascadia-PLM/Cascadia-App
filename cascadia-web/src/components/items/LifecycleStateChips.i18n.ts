// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    filterByState: 'Filter by state',
  },
  'zh-CN': {
    filterByState: '按状态筛选',
  },
} as const

export const lifecycleStateChips_i18n_namespace = bundle(
  'items.lifecycleStateChips',
  messages,
)

declare global {
  interface I18nResources {
    'items.lifecycleStateChips': typeof messages.en
  }
}
