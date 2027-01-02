// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    today: 'Today',
    yesterday: 'Yesterday',
    loadFailed: 'Failed to load change orders.',
    loadHint: 'This feature requires the ECOs API endpoint to be implemented.',
    daysAgo: '{{count}} days ago',
    weeksAgo: '{{count}} weeks ago',
    newEco: 'New ECO',
    noDescription: 'No description',
    itemCount_one: '{{count}} item',
    itemCount_other: '{{count}} items',
    released: 'Released {{time}}',
    started: 'Started {{time}}',
    viewEco: 'View ECO',
    noChangeOrders: 'No change orders found for this design.',
    noMatches: 'No change orders match the selected filter.',
  },
  'zh-CN': {
    today: '今天',
    yesterday: '昨天',
    loadFailed: '加载工程变更单失败。',
    loadHint: '此功能需要实现 ECOs API 端点。',
    daysAgo: '{{count}} 天前',
    weeksAgo: '{{count}} 周前',
    newEco: '新建工程变更单',
    noDescription: '无描述',
    itemCount_one: '{{count}} 个对象',
    itemCount_other: '{{count}} 个对象',
    released: '发布于{{time}}',
    started: '开始于{{time}}',
    viewEco: '查看工程变更单',
    noChangeOrders: '此设计空间未找到工程变更单。',
    noMatches: '没有符合筛选条件的工程变更单。',
  },
} as const

export const changeOrdersTab_i18n_namespace = bundle(
  'designs.changeOrdersTab',
  messages,
)

declare global {
  interface I18nResources {
    'designs.changeOrdersTab': typeof messages.en
  }
}
