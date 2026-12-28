// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    noRows: 'No rows',
    nothingMatched: 'Nothing matched the filters',
  },
  'zh-CN': {
    noRows: '没有行',
    nothingMatched: '没有符合筛选条件的内容',
  },
} as const

export const dialogDataGrid_i18n_namespace = bundle(
  'components.ai.dialogDataGrid',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.dialogDataGrid': typeof messages.en
  }
}
