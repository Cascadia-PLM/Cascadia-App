// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    changeOrder: 'Change Order',
  },
  'zh-CN': {
    changeOrder: '工程变更单',
  },
} as const

export const changeOrderGraphItemNode_i18n_namespace = bundle(
  'changeOrders.changeOrderGraphItemNode',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderGraphItemNode': typeof messages.en
  }
}
