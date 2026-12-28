// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    note: 'Some designs that use copies of these items were left out, because you or the creator of this change order has no access to them. Their copies stay as they are.',
  },
  'zh-CN': {
    note: '这些对象的部分副本所在的设计空间已被排除，因为你或此工程变更单的创建者无权访问它们。这些副本保持原样。',
  },
} as const

export const addedItemsAnswer_i18n_namespace = bundle(
  'changeOrders.addedItemsAnswer',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.addedItemsAnswer': typeof messages.en
  }
}
