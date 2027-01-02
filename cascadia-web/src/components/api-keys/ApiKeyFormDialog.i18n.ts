// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    failedSave: 'Failed to save API key',
    editTitle: 'Edit API key',
    createTitle: 'Create API key',
    editDescription:
      'Scope changes take effect on the next request. The secret is unchanged — use Rotate to replace it.',
    createDescription:
      'The key acts as its owner. Scope it to the narrowest set of permissions and roles the client actually needs.',
    namePlaceholder: 'CI pipeline, CAD connector, …',
    expiresInDays: 'Expires in (days)',
    policyDefault: 'Policy default',
    policyDefaultValue: 'Policy default: {{days}}',
    expiryRequired: 'The policy requires an expiry — enter one.',
    neverExpires: 'This key will not expire.',
    expiresInDaysValue: 'Expires in {{days}} days.',
    maximumAllowed: 'Maximum allowed: {{days}} days.',
    createKey: 'Create key',
  },
  'zh-CN': {
    failedSave: '保存 API 密钥失败',
    editTitle: '编辑 API 密钥',
    createTitle: '创建 API 密钥',
    editDescription:
      '范围更改会在下一次请求时生效。密钥本身不变——请使用“轮换”来替换它。',
    createDescription:
      '密钥以其所有者身份操作。请将其限定为客户端实际需要的最小权限和角色范围。',
    namePlaceholder: 'CI 流水线、CAD 连接器等...',
    expiresInDays: '过期时间（天）',
    policyDefault: '策略默认值',
    policyDefaultValue: '策略默认值：{{days}}',
    expiryRequired: '策略要求设置过期时间——请输入。',
    neverExpires: '此密钥不会过期。',
    expiresInDaysValue: '{{days}} 天后过期。',
    maximumAllowed: '最大允许：{{days}} 天。',
    createKey: '创建密钥',
  },
} as const

export const apiKeyFormDialog_i18n_namespace = bundle(
  'components.apiKeys.formDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.formDialog': typeof messages.en
  }
}
