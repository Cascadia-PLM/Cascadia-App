// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    placeholder: 'Search items...{{shortcut}}',
    noResults: 'No items found for "{{query}}"',
    design: 'Design:',
    viewAll: 'View all results for "{{query}}"',
  },
  'zh-CN': {
    placeholder: '搜索对象...{{shortcut}}',
    noResults: '未找到与“{{query}}”匹配的对象',
    design: '设计空间：',
    viewAll: '查看“{{query}}”的全部结果',
  },
} as const

export const enterpriseSearchBar_i18n_namespace = bundle(
  'layout.enterpriseSearchBar',
  messages,
)

declare global {
  interface I18nResources {
    'layout.enterpriseSearchBar': typeof messages.en
  }
}
