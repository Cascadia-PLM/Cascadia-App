// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Activity',
    description: '{{name}} ({{prefix}}…) — most recent first.',
    loading: 'Loading activity…',
    samplingNote:
      'Successful requests are sampled at most once a minute, so this is a usage timeline rather than a complete request log. Every rejection is recorded.',
    noActivity: 'No activity recorded for this key yet.',
    outcome: 'Outcome',
    request: 'Request',
    outcomeSuccess: 'Authenticated',
    outcomeExpired: 'Rejected — expired',
    outcomeDisabled: 'Rejected — disabled',
    outcomeRevoked: 'Rejected — revoked',
    outcomeInactiveUser: 'Rejected — owner inactive',
  },
  'zh-CN': {
    title: '活动',
    description: '{{name}}（{{prefix}}...）— 按时间从新到旧。',
    loading: '加载活动中...',
    samplingNote:
      '成功请求每分钟最多采样一次，因此这是使用时间线而非完整的请求日志。每次拒绝都会被记录。',
    noActivity: '此密钥尚未记录任何活动。',
    outcome: '结果',
    request: '请求',
    outcomeSuccess: '已认证',
    outcomeExpired: '已拒绝——已过期',
    outcomeDisabled: '已拒绝——已禁用',
    outcomeRevoked: '已拒绝——已撤销',
    outcomeInactiveUser: '已拒绝——所有者未启用',
  },
} as const

export const apiKeyActivityDialog_i18n_namespace = bundle(
  'components.apiKeys.activityDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.activityDialog': typeof messages.en
  }
}
