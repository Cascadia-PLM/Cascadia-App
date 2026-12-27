// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    itemNumber: 'Item Number',
    revision: 'Revision',
    state: 'State',
    modified: 'Modified',
    filterPlaceholder: 'Filter...',
    filterStatePlaceholder: 'Filter state...',
    noItemsHistorical: 'No items found at this point in history',
    noItems: 'No items in this library',
    emptyDescription: 'Items added to this library design will appear here.',
  },
  'zh-CN': {
    itemNumber: '对象编号',
    revision: '修订',
    state: '状态',
    modified: '修改时间',
    filterPlaceholder: '筛选...',
    filterStatePlaceholder: '筛选状态...',
    noItemsHistorical: '此历史时间点未找到对象',
    noItems: '此设计库中暂无对象',
    emptyDescription: '添加到此设计库的对象将显示在这里。',
  },
} as const

export const libraryItemsTab_i18n_namespace = bundle(
  'designs.libraryItemsTab',
  messages,
)

declare global {
  interface I18nResources {
    'designs.libraryItemsTab': typeof messages.en
  }
}
