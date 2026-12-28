// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    filterByName: 'Filter by name...',
    filterOff: 'Off',
    filterAutoDisabled: 'Auto-disabled',
    badgeActive: 'active',
    badgeOff: 'off',
    badgeAutoDisabled: 'auto-disabled',
    autoDisabledTitle: 'Switched off automatically after repeated failures',
    events: 'Events',
    allTypesTitle: 'Every type, including ones a future release adds',
    allTypes: 'all types',
    typesCount: '{{count}} types',
    signing: 'Signing',
    unsignedTitle:
      'Deliveries are sent unsigned — the receiver cannot verify them',
    unsigned: 'unsigned',
    lastDelivered: 'Last delivered',
    deliveryLog: 'Delivery log',
    rotateSigningSecret: 'Rotate signing secret',
    emptyMessage: 'No webhook subscriptions',
    emptyDescription:
      'Create one to deliver domain events to an external system.',
  },
  'zh-CN': {
    filterByName: '按名称筛选...',
    filterOff: '关闭',
    filterAutoDisabled: '自动禁用',
    badgeActive: '启用',
    badgeOff: '关闭',
    badgeAutoDisabled: '自动禁用',
    autoDisabledTitle: '在反复失败后自动关闭',
    events: '事件',
    allTypesTitle: '所有类型，包括未来版本新增的类型',
    allTypes: '所有类型',
    typesCount: '{{count}} 种类型',
    signing: '签名',
    unsignedTitle: '投递以未签名方式发送——接收方无法验证它们',
    unsigned: '未签名',
    lastDelivered: '最近投递',
    deliveryLog: '投递日志',
    rotateSigningSecret: '轮换签名密钥',
    emptyMessage: '没有 Webhook 订阅',
    emptyDescription: '创建一个订阅以将领域事件投递到外部系统。',
  },
} as const

export const webhookSubscriptionsTable_i18n_namespace = bundle(
  'components.webhooks.subscriptionsTable',
  messages,
)

declare global {
  interface I18nResources {
    'components.webhooks.subscriptionsTable': typeof messages.en
  }
}
