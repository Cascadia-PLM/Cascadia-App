// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    abandonedDescription:
      'Retention gave up waiting for this consumer. Its backlog is forfeit — resuming it will not bring the skipped events back.',
    parkedDescription:
      'Parked after repeated failures. It will not retry on its own until you resume it or skip the event it is stuck on.',
    retryingDescription:
      'Still retrying. The cursor has not moved past the event below.',
    consecutiveFailures: 'Consecutive failures',
    stuckAtSeq: 'Stuck at seq',
    cursor: 'Cursor',
    lastFailure: 'Last failure',
    nextAttempt: 'Next attempt',
    parked: 'Parked',
    noErrorRecorded: 'No error recorded.',
    skipSeq: 'Skip seq {{seq}}',
    resume: 'Resume',
  },
  'zh-CN': {
    abandonedDescription:
      '保留策略已放弃等待此消费者。其积压内容已作废——即使恢复，也不会找回已跳过的事件。',
    parkedDescription:
      '在反复失败后已暂停。在你恢复它或跳过其卡住的事件之前，它不会自行重试。',
    retryingDescription: '仍在重试。游标尚未越过下方的事件。',
    consecutiveFailures: '连续失败次数',
    stuckAtSeq: '卡在序号',
    cursor: '游标',
    lastFailure: '最近失败',
    nextAttempt: '下次尝试',
    parked: '已暂停',
    noErrorRecorded: '未记录错误。',
    skipSeq: '跳过序号 {{seq}}',
    resume: '恢复',
  },
} as const

export const consumerErrorDialog_i18n_namespace = bundle(
  'components.events.consumerErrorDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.events.consumerErrorDialog': typeof messages.en
  }
}
