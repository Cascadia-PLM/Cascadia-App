// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    searchPlaceholder: 'Search...',
    showAllItems: 'Show all {{count}} items',
    libraries: 'Libraries',
    showAllLibraries: 'Show all {{count}} libraries',
    noResults: 'No results found',
  },
  'zh-CN': {
    searchPlaceholder: '搜索...',
    showAllItems: '显示全部 {{count}} 个条目',
    libraries: '资料库',
    showAllLibraries: '显示全部 {{count}} 个资料库',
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
