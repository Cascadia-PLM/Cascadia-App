// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    usageEdgeLabel: 'used by',
  },
  'zh-CN': {
    usageEdgeLabel: '被引用',
  },
} as const

export const edgeStyles_i18n_namespace = bundle('graph.edgeStyles', messages)

declare global {
  interface I18nResources {
    'graph.edgeStyles': typeof messages.en
  }
}
