// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    editSubscription: 'Edit subscription',
    newSubscription: 'New webhook subscription',
    descriptionBeforeCode:
      'Deliveries are sent in event order, at least once, and a receiver should dedupe on the',
    descriptionAfterCode: 'header.',
    namePlaceholder: 'ERP sync',
    targetUrl: 'Target URL',
    urlHelp:
      'Must be a public address. Private, loopback and link-local targets are refused, and redirects are never followed.',
    everyProgram: 'Every program',
    programHelp:
      'A scoped subscription receives only the events it can attribute to that program. A change order whose designs span programs is heard only by subscriptions for every program.',
    eventTypes: 'Event types',
    eventTypesHelp:
      'Select none to receive every type, including types added by a future release.',
    signDeliveries: 'Sign deliveries',
    signHelpBefore: 'Recommended. Creation is refused when the instance has no',
    signHelpAfter: ', rather than storing a signing key in the clear.',
    allowPlaintextBefore: 'Allow a plaintext',
    allowPlaintextAfter: 'target',
    allowPlaintextHelp:
      'Only for a receiver inside your own network. The body and its signature are both visible in transit.',
  },
  'zh-CN': {
    editSubscription: '编辑订阅',
    newSubscription: '新建 Webhook 订阅',
    descriptionBeforeCode: '投递按事件顺序发送，至少一次，接收方应根据',
    descriptionAfterCode: '请求头进行去重。',
    namePlaceholder: 'ERP 同步',
    targetUrl: '目标 URL',
    urlHelp:
      '必须是公网地址。私有地址、回环地址和链路本地地址会被拒绝，且不会跟随重定向。',
    everyProgram: '所有项目',
    programHelp:
      '限定范围的订阅只接收可归属于该项目的事件。如果一个工程变更单的设计空间跨越多个项目，则只有面向所有项目的订阅才能收到该事件。',
    eventTypes: '事件类型',
    eventTypesHelp: '不选择任何类型即接收所有类型，包括未来版本新增的类型。',
    signDeliveries: '签署投递',
    signHelpBefore: '建议启用。当实例没有',
    signHelpAfter: '时，创建会被拒绝，而不是以明文存储签名密钥。',
    allowPlaintextBefore: '允许明文',
    allowPlaintextAfter: '目标',
    allowPlaintextHelp:
      '仅适用于位于你自有网络内的接收方。请求体及其签名在传输过程中均可见。',
  },
} as const

export const webhookFormDialog_i18n_namespace = bundle(
  'components.webhooks.formDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.webhooks.formDialog': typeof messages.en
  }
}
