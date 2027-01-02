// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed: 'Failed to load graph data',
  },
  'zh-CN': {
    loadFailed: '加载图谱数据失败',
  },
} as const

export const useRelationshipGraph_i18n_namespace = bundle(
  'items.useRelationshipGraph',
  messages,
)

declare global {
  interface I18nResources {
    'items.useRelationshipGraph': typeof messages.en
  }
}
