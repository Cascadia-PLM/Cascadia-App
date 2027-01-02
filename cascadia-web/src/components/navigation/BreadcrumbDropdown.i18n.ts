// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    showAllItems: 'Show all {{count}} items',
    showAllLibraries: 'Show all {{count}} libraries',
    noResults: 'No results found',
  },
  'zh-CN': {
    showAllItems: '显示全部 {{count}} 个对象',
    showAllLibraries: '显示全部 {{count}} 个设计库',
    noResults: '未找到结果',
  },
} as const

export const breadcrumbDropdown_i18n_namespace = bundle(
  'navigation.breadcrumbDropdown',
  messages,
)

declare global {
  interface I18nResources {
    'navigation.breadcrumbDropdown': typeof messages.en
  }
}
