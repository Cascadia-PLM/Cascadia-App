// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'API Keys',
    subtitle:
      'Every key and connected app on this instance, and the policy applied when new ones are issued',
    statusExpired: 'Expired',
    statusRevoked: 'Revoked',
    unscopedRoleWarning_one:
      '{{count}} active key inherits every role their owner holds',
    unscopedRoleWarning_other:
      '{{count}} active keys inherit every role their owner holds',
    unscopedRoleExplanation:
      'Role scope is separate from permission scope, so these clear role-gated actions — such as bypassing branch protection on import — regardless of how narrow their permissions are. Edit a key to restrict its roles.',
    keysTitle: 'Keys',
    statusCount: '{{count}} {{label}}',
    keysDescription:
      'Key material is shown once at creation and never again — only a hash is stored, so a lost key is rotated, not recovered.',
    searchPlaceholder: 'Search by key name, prefix, or owner',
    loadingKeys: 'Loading keys…',
    connectedAppsTitle: 'Connected apps',
    connectedAppsDescription:
      'Apps people signed in from, such as Claude. Each acts as the person who connected it, through the MCP endpoint only.',
  },
  'zh-CN': {
    title: 'API 密钥',
    subtitle: '此实例上的所有密钥和已连接应用，以及签发新密钥时应用的策略',
    statusExpired: '已过期',
    statusRevoked: '已撤销',
    unscopedRoleWarning_one: '{{count}} 个有效密钥继承其所有者拥有的全部角色',
    unscopedRoleWarning_other: '{{count}} 个有效密钥继承其所有者拥有的全部角色',
    unscopedRoleExplanation:
      '角色范围与权限范围相互独立，因此无论权限范围多窄，这些密钥都能执行受角色限制的操作——例如在导入时绕过分支保护。请编辑密钥以限制其角色。',
    keysTitle: '密钥',
    statusCount: '{{count}} 个{{label}}',
    keysDescription:
      '密钥内容仅在创建时显示一次，之后不再显示——系统只保存哈希，因此丢失的密钥只能轮换，无法找回。',
    searchPlaceholder: '按密钥名称、前缀或所有者搜索',
    loadingKeys: '加载密钥中...',
    connectedAppsTitle: '已连接应用',
    connectedAppsDescription:
      '用户登录过的应用，例如 Claude。每个应用仅通过 MCP 端点，以连接它的用户身份操作。',
  },
} as const

export const adminApiKeys_i18n_namespace = bundle(
  'routes.admin.apiKeys',
  messages,
)

declare global {
  interface I18nResources {
    'routes.admin.apiKeys': typeof messages.en
  }
}
