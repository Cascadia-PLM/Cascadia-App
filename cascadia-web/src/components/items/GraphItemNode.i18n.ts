// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    designCodes: 'Design: {{codes}}',
    currentItem: 'Current Item',
  },
  'zh-CN': {
    designCodes: '设计空间：{{codes}}',
    currentItem: '当前对象',
  },
} as const

export const graphItemNode_i18n_namespace = bundle(
  'items.graphItemNode',
  messages,
)

declare global {
  interface I18nResources {
    'items.graphItemNode': typeof messages.en
  }
}
