// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    consumerParkedTitle_one: 'An event consumer is parked',
    consumerParkedTitle_other: '{{count}} event consumers are parked',
    consumerParkedDescription:
      '{{ids}} — stopped retrying after repeated failures. Nothing behind the cursor is being handled, and the log cannot be pruned past it.',
    forgetTitle: 'Forget {{id}}?',
    forgetDescriptionWithLag:
      'This deletes the cursor row, abandoning the {{lag}} event(s) it has not handled. They will never be delivered to it. If the consumer is re-registered it restarts wherever its code declares — which for most consumers means treating everything now in the log as already delivered. Use this for a consumer no process owns any more, not to unstick a working one.',
    forgetDescriptionWithoutLag:
      'This deletes the cursor row. The consumer is up to date, so nothing is lost today, but a re-registered consumer restarts wherever its code declares rather than where this cursor sat.',
    forgetCursor: 'Forget the cursor',
    title: 'Domain Events',
    headOfLog: 'Head of log',
    consumers: 'Consumers',
    behind: 'Behind',
    parked: 'Parked',
    abandoned: 'Abandoned',
    eventTypesTitle: 'Event types this build emits',
    eventTypesDescription:
      'The catalog an extension can subscribe to. A type absent here is a type nothing in this instance publishes.',
    subject: 'Subject',
    versionShort: 'v',
  },
  'zh-CN': {
    consumerParkedTitle_one: '有一个事件消费者已暂停',
    consumerParkedTitle_other: '有 {{count}} 个事件消费者已暂停',
    consumerParkedDescription:
      '{{ids}} — 在反复失败后停止重试。游标之后的内容不会得到处理，日志也无法裁剪到此游标之后。',
    forgetTitle: '遗忘 {{id}}？',
    forgetDescriptionWithLag:
      '这会删除游标行，并放弃其尚未处理的 {{lag}} 个事件。这些事件将永远不会再投递给它。如果该消费者重新注册，它会从其代码声明的位置重新开始——对大多数消费者而言，这意味着把当前日志中的所有内容都视为已投递。此操作适用于已无任何进程负责的消费者，不要用它来解除正常工作消费者的卡住状态。',
    forgetDescriptionWithoutLag:
      '这会删除游标行。该消费者已是最新状态，因此当前不会丢失任何内容，但重新注册的消费者会从其代码声明的位置重新开始，而不是此游标所在的位置。',
    forgetCursor: '遗忘此游标',
    title: '领域事件',
    headOfLog: '日志头',
    consumers: '消费者',
    behind: '滞后',
    parked: '已暂停',
    abandoned: '已放弃',
    eventTypesTitle: '此构建发出的事件类型',
    eventTypesDescription:
      '扩展可以订阅的目录。此处缺失的类型表示此实例中没有任何内容发布该类型。',
    subject: '主题',
    versionShort: 'v',
  },
} as const

export const adminEvents_i18n_namespace = bundle(
  'routes.admin.events',
  messages,
)

declare global {
  interface I18nResources {
    'routes.admin.events': typeof messages.en
  }
}
