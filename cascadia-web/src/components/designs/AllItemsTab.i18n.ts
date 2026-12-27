// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    errorLoading:
      'Failed to load items. The API endpoint may not be implemented yet.',
    errorHint:
      'This feature requires the items API endpoint to be implemented.',
    searchPlaceholder: 'Search items...',
    state: 'State',
    allStates: 'All States',
    newItem: 'New Item',
    allItems: 'All Items',
    itemsShown_one: '{{shown}} of {{total}} item',
    itemsShown_other: '{{shown}} of {{total}} items',
    historical: '(viewing historical state)',
    number: 'Number',
    rev: 'Rev',
    modified: 'Modified',
    noItems: 'No items found in this design.',
    noMatches: 'No items match your filters.',
  },
  'zh-CN': {
    errorLoading: '加载对象失败。该 API 端点可能尚未实现。',
    errorHint: '此功能需要实现 items API 端点。',
    searchPlaceholder: '搜索对象...',
    state: '状态',
    allStates: '全部状态',
    newItem: '新建对象',
    allItems: '全部对象',
    itemsShown_one: '显示 {{shown}} / {{total}} 个对象',
    itemsShown_other: '显示 {{shown}} / {{total}} 个对象',
    historical: '（正在查看历史状态）',
    number: '编号',
    rev: '修订',
    modified: '修改时间',
    noItems: '此设计空间中未找到对象。',
    noMatches: '没有符合筛选条件的对象。',
  },
} as const

export const allItemsTab_i18n_namespace = bundle(
  'designs.allItemsTab',
  messages,
)

declare global {
  interface I18nResources {
    'designs.allItemsTab': typeof messages.en
  }
}
