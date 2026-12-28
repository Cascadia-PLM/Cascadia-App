// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    dragHint: 'Drag to reposition • Double-click to reset',
  },
  'zh-CN': {
    dragHint: '拖动重新定位 • 双击重置',
  },
} as const

export const relationshipEdge_i18n_namespace = bundle(
  'graph.relationshipEdge',
  messages,
)

declare global {
  interface I18nResources {
    'graph.relationshipEdge': typeof messages.en
  }
}
