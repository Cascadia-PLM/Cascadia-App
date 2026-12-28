// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    rows: '{{rows}} rows',
    showingFirst: 'Showing the first {{shown}} of {{total}}',
    showingItems: 'Showing {{shown}} of {{total}} items',
    itemsCount: '{{count}} items',
    loadError: 'This dialog could not be loaded. It may have been deleted.',
  },
  'zh-CN': {
    rows: '{{rows}} 行',
    showingFirst: '显示前 {{shown}} 条，共 {{total}} 条',
    showingItems: '显示 {{shown}} 个项目，共 {{total}} 个项目',
    itemsCount: '{{count}} 个项目',
    loadError: '无法加载此对话框。它可能已被删除。',
  },
} as const

export const chatDialog_i18n_namespace = bundle(
  'components.ai.dialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.dialog': typeof messages.en
  }
}
