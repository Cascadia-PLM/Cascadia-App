// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Webhooks',
    newSubscription: 'New subscription',
    rotateTitle: 'Rotate the secret for {{name}}?',
    rotateDescription:
      'The current secret stops working immediately. Every delivery signed with it will fail verification until the receiver has the new one, and the new secret is shown only once.',
    rotateSecret: 'Rotate the secret',
    deleteTitle: 'Delete {{name}}?',
    deleteDescription:
      'The subscription stops matching events immediately and its signing secret becomes unusable. Deliveries still queued are expired rather than sent. Its delivery history stays readable until retention prunes it.',
    deleteSubscription: 'Delete the subscription',
    nothingDelivered: 'Nothing is being delivered.',
    noDispatcherYet:
      'No jobs worker has run the webhook dispatcher on this instance yet.',
    dispatcherBehind:
      'The webhook dispatcher has not moved since {{time}} and is {{lag}} events behind.',
    dispatcherExplanation:
      'Webhooks are sent by the jobs worker, not the web server, so start one.',
    autoDisabled_one: 'One subscription was disabled automatically.',
    autoDisabled_other: '{{count}} subscriptions were disabled automatically.',
    autoDisabledDescription:
      'Nothing is being delivered to {{names}} — the receiver failed repeatedly, or answered 410 Gone. Fix the endpoint, then enable it again.',
  },
  'zh-CN': {
    title: 'Webhook',
    newSubscription: '新建订阅',
    rotateTitle: '轮换 {{name}} 的密钥？',
    rotateDescription:
      '当前密钥会立即失效。在接收方拿到新密钥之前，所有使用旧密钥签名的投递都将验证失败，并且新密钥仅显示一次。',
    rotateSecret: '轮换密钥',
    deleteTitle: '删除 {{name}}？',
    deleteDescription:
      '该订阅会立即停止匹配事件，其签名密钥也将无法使用。仍在队列中的投递会过期而不会发送。其投递历史在保留策略清理之前仍可查看。',
    deleteSubscription: '删除订阅',
    nothingDelivered: '当前没有任何内容正在投递。',
    noDispatcherYet: '此实例上尚无作业工作进程运行 Webhook 调度器。',
    dispatcherBehind:
      'Webhook 调度器自 {{time}} 起未有进展，目前已落后 {{lag}} 个事件。',
    dispatcherExplanation:
      'Webhook 由作业工作进程发送，而不是 Web 服务器，请启动一个工作进程。',
    autoDisabled_one: '有一个订阅已被自动禁用。',
    autoDisabled_other: '有 {{count}} 个订阅已被自动禁用。',
    autoDisabledDescription:
      '没有任何内容投递给 {{names}} — 接收方反复失败，或返回了 410 Gone。请修复端点，然后重新启用。',
  },
} as const

export const adminWebhooks_i18n_namespace = bundle(
  'routes.admin.webhooks',
  messages,
)

declare global {
  interface I18nResources {
    'routes.admin.webhooks': typeof messages.en
  }
}
