// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    consumer: 'Consumer',
    filterById: 'Filter by id...',
    filterBehind: 'Behind',
    filterRetrying: 'Retrying',
    filterParked: 'Parked',
    filterAbandoned: 'Abandoned',
    badgeCurrent: 'current',
    badgeBehind: 'behind',
    badgeRetrying: 'retrying',
    badgeParked: 'parked',
    badgeAbandoned: 'abandoned',
    abandonedTitle:
      'Retention gave up waiting: this backlog is forfeit and the consumer must be re-registered',
    parkedTitle:
      'Stopped retrying after repeated failures — resume it, or skip the event it is stuck on',
    lag: 'Lag',
    cursor: 'Cursor',
    seeError: '{{count}} — see error',
    lastProgress: 'Last progress',
    polledBy: 'Polled by',
    thisProcess: 'this process',
    elsewhere: 'elsewhere',
    thisProcessTitle: 'This process registers the consumer and polls it',
    elsewhereTitle:
      'Registered in another process — the jobs worker, for the relay and the webhook dispatcher. The usual reading, not a fault.',
    resume: 'Resume',
    skipEvent: 'Skip the failing event',
    forgetCursor: 'Forget this cursor',
    emptyMessage: 'No consumer has a cursor yet',
    emptyDescription: 'A cursor row appears the first time a consumer runs.',
  },
  'zh-CN': {
    consumer: '消费者',
    filterById: '按 ID 筛选...',
    filterBehind: '滞后',
    filterRetrying: '重试中',
    filterParked: '已暂停',
    filterAbandoned: '已放弃',
    badgeCurrent: '正常',
    badgeBehind: '滞后',
    badgeRetrying: '重试中',
    badgeParked: '已暂停',
    badgeAbandoned: '已放弃',
    abandonedTitle: '保留策略已放弃等待：此积压已作废，必须重新注册该消费者',
    parkedTitle: '在反复失败后停止重试——请恢复它，或跳过其卡住的事件',
    lag: '滞后',
    cursor: '游标',
    seeError: '{{count}} — 查看错误',
    lastProgress: '最近进展',
    polledBy: '轮询进程',
    thisProcess: '此进程',
    elsewhere: '其他位置',
    thisProcessTitle: '此进程注册并轮询该消费者',
    elsewhereTitle:
      '在另一个进程中注册——中继和 Webhook 调度器由作业工作进程负责。这是正常情况，不是故障。',
    resume: '恢复',
    skipEvent: '跳过失败的事件',
    forgetCursor: '遗忘此游标',
    emptyMessage: '尚无消费者拥有游标',
    emptyDescription: '消费者第一次运行时会出现游标行。',
  },
} as const

export const eventConsumersTable_i18n_namespace = bundle(
  'components.events.consumersTable',
  messages,
)

declare global {
  interface I18nResources {
    'components.events.consumersTable': typeof messages.en
  }
}
